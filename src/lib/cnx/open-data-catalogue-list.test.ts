import * as fs from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bakeCatalogue } from "../../../scripts/list-datagoth-cnx.mjs";

const NOW = new Date("2026-11-29T15:10:00.000Z");
const SCRATCH = process.env.RUNNER_TEMP ? join(process.env.RUNNER_TEMP, "cnx-catalogue-tests") : "/Volumes/Data/agent-scratch/cnx-catalogue-bake-2026-11-29/test-data";
const dirs: string[] = [];
const OLD = JSON.stringify({ generatedAt: "2026-10-21T17:09:30.333Z", datasets: [{ id: "retained" }] });
const packet = (results: unknown[], count = results.length) => ({ success: true, result: { count, results } });
const pkg = (id: string) => ({ id, title: `Dataset ${id}`, metadata_modified: "2020-02-01T00:00:00", resources: [{ id: `resource-${id}`, url: `https://agency.go.th/${id}.csv`, format: "CSV" }] });
async function fixture() {
  await fs.mkdir(SCRATCH, { recursive: true });
  const outputDir = await fs.mkdtemp(join(SCRATCH, "case-")); dirs.push(outputDir);
  await Promise.all(["index.json", "all.json"].map(name => fs.writeFile(join(outputDir, name), OLD)));
  await fs.writeFile(join(outputDir, "retained.csv"), "existing mirror");
  return outputDir;
}
async function preserved(outputDir: string) {
  expect(await fs.readFile(join(outputDir, "index.json"), "utf8")).toBe(OLD);
  expect(await fs.readFile(join(outputDir, "all.json"), "utf8")).toBe(OLD);
  expect(await fs.readFile(join(outputDir, "retained.csv"), "utf8")).toBe("existing mirror");
  expect((await fs.readdir(outputDir)).filter(name => name.endsWith(".tmp"))).toEqual([]);
}
beforeEach(() => vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Real network forbidden in catalogue tests"); })));
afterEach(async () => { vi.unstubAllGlobals(); await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true }))); });

describe("metadata-only catalogue bake", () => {
  it("deduplicates complete bilingual metadata, preserves source clocks/URLs and never fetches resources", async () => {
    const outputDir = await fixture(); const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input)); calls.push(url.href);
      expect(url.origin).toBe("https://data.go.th"); expect(url.pathname).toBe("/api/3/action/package_search");
      expect(url.searchParams.get("rows")).toBe("50");
      return Response.json(packet(url.searchParams.get("q") === "เชียงใหม่" ? [pkg("a"), pkg("shared")] : [pkg("shared"), pkg("b")]));
    });
    const result = await bakeCatalogue({ outputDir, queries: ["เชียงใหม่", "Chiang Mai"], now: () => NOW, listOptions: { fetchImpl, attempts: 1 } });
    expect(result.totalDatasets).toBe(3); expect(result.fetched).toBe(0); expect(result.metadataOnly).toBe(true); expect(result.failed).toBe(0);
    expect(result.generatedAt).toBe(NOW.toISOString());
    expect(result.datasets[0]).toMatchObject({ metadataModified: "2020-02-01T00:00:00", url: "https://agency.go.th/a.csv", fetchedAt: NOW.toISOString() });
    expect(result.datasets[0]).not.toHaveProperty("observedAt");
    expect(calls).toHaveLength(2); expect(fetch).not.toHaveBeenCalled();
    expect(JSON.parse(await fs.readFile(join(outputDir, "index.json"), "utf8"))).toEqual(result);
    const all = JSON.parse(await fs.readFile(join(outputDir, "all.json"), "utf8"));
    expect(all.generatedAt).toBe(result.generatedAt); expect(all.datasets).toEqual(result.datasets);
    expect(await fs.readFile(join(outputDir, "retained.csv"), "utf8")).toBe("existing mirror");
  });

  it("redacts summaries, titles, publishers and tags through the existing contact policy", async () => {
    const outputDir = await fixture();
    const personal = "0812345678 test.person@gmail.com";
    const source = { ...pkg("a"), title: `Title ${personal}`, organization: { title: `Office ${personal}` }, notes_en: `Notes ${personal}; official@agency.go.th`, tags: [{ name: `Tag ${personal}` }] };
    const result = await bakeCatalogue({ outputDir, now: () => NOW, listOptions: { fetchImpl: async () => Response.json(packet([source])), attempts: 1 } });
    const serialized = JSON.stringify(result);
    expect(serialized.includes("0812345678")).toBe(false); expect(serialized.includes("test.person@gmail.com")).toBe(false);
    expect(result.datasets[0].summary).toContain("official@agency.go.th");
    expect(result.datasets[0].url).toBe(source.resources[0].url);
    expect(source.resources[0].id).toBe("resource-a");
  });

  it.each([
    {}, { success: false, error: { message: "upstream API failure" } },
    packet([], 0), { success: true, result: { count: "1", results: [pkg("a")] } },
  ])("preserves the valid catalogue on malformed/API-error/empty response %j", async body => {
    const outputDir = await fixture();
    await expect(bakeCatalogue({ outputDir, listOptions: { fetchImpl: async () => Response.json(body), attempts: 1 } })).rejects.toThrow();
    await preserved(outputDir);
  });

  it("preserves both files when the second query fails after the first succeeds", async () => {
    const outputDir = await fixture(); let calls = 0;
    await expect(bakeCatalogue({ outputDir, queries: ["เชียงใหม่", "Chiang Mai"], listOptions: { fetchImpl: async () => ++calls === 1 ? Response.json(packet([pkg("a")])) : new Response("failed", { status: 503 }), attempts: 1 } })).rejects.toThrow(/enumeration failed/);
    await preserved(outputDir);
  });

  it("preserves both files when a later catalogue page is incomplete", async () => {
    const outputDir = await fixture(); let calls = 0;
    await expect(bakeCatalogue({ outputDir, listOptions: { pageSize: 1, fetchImpl: async () => Response.json(++calls === 1 ? packet([pkg("a")], 2) : packet([], 2)), attempts: 1 } })).rejects.toThrow(/population incomplete/);
    await preserved(outputDir);
  });

  it("preserves both files when the provider times out", async () => {
    const outputDir = await fixture();
    await expect(bakeCatalogue({ outputDir, listOptions: { fetchImpl: async () => { throw Object.assign(new Error("timeout"), { name: "TimeoutError" }); }, attempts: 1 } })).rejects.toThrow(/timeout/);
    await preserved(outputDir);
  });

  it("rolls back the complete all.json if publishing index.json fails", async () => {
    const outputDir = await fixture(); let failed = false;
    const fileOps = { ...fs, rename: async (from: Parameters<typeof fs.rename>[0], to: Parameters<typeof fs.rename>[1]) => {
      if (!failed && to === join(outputDir, "index.json")) { failed = true; throw new Error("simulated index publication failure"); }
      return fs.rename(from, to);
    } };
    await expect(bakeCatalogue({ outputDir, fileOps, listOptions: { fetchImpl: async () => Response.json(packet([pkg("a")])), attempts: 1 } })).rejects.toThrow(/publication failure/);
    await preserved(outputDir);
  });
});
