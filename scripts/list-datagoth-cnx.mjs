#!/usr/bin/env node
// Metadata-only catalogue bake. No resource URLs are fetched.
// Run: node scripts/list-datagoth-cnx.mjs --both
import * as fs from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { listAll } from "./fetch-datagoth-core.mjs";
import { redactDatasetMetadata } from "./redact-personal-contacts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data", "cnx", "open-data");
const text = (...values) => values.find(value => typeof value === "string" && value.trim()) ?? "";

function normalise(pkg, fetchedAt) {
  const resource = Array.isArray(pkg.resources) ? pkg.resources[0] ?? {} : {};
  const safe = redactDatasetMetadata({
    nameTh: text(pkg.title_th, pkg.title, pkg.id, pkg.name),
    nameEn: text(pkg.title_en, pkg.title, pkg.id, pkg.name),
    publisher: text(pkg.organization?.title, pkg.author, "data.go.th"),
    notesTh: text(pkg.notes_th), notesEn: text(pkg.notes_en, pkg.notes),
    tags: (Array.isArray(pkg.tags) ? pkg.tags : []).map(tag => text(tag?.name_th, tag?.name_en, tag?.display_name, tag?.name)).filter(Boolean),
  });
  return {
    id: pkg.id || pkg.name, nameTh: safe.nameTh, nameEn: safe.nameEn,
    publisher: safe.publisher, format: text(resource.format, "UNKNOWN").toUpperCase(),
    url: typeof resource.url === "string" ? resource.url : "",
    tags: safe.tags, fetchedAt,
    metadataModified: typeof pkg.metadata_modified === "string" ? pkg.metadata_modified : undefined,
    byteSize: typeof resource.size === "number" ? resource.size : null,
    // The helper redacts notes, not an arbitrary summary property.
    summary: safe.notesEn || safe.notesTh || "",
  };
}

async function publish(outputDir, index, fileOps) {
  await fileOps.mkdir(outputDir, { recursive: true });
  // Publish all.json first: even a process interruption cannot put a fresh
  // index timestamp over the previous all.json payload. Release both assets
  // together after reviewing the completed bake.
  const names = ["all.json", "index.json"];
  const payloads = [JSON.stringify({ generatedAt: index.generatedAt, datasets: index.datasets }, null, 2), JSON.stringify(index, null, 2)];
  const suffix = randomUUID();
  const files = names.map(name => join(outputDir, name));
  const temporary = files.map(file => `${file}.${suffix}.tmp`);
  const previous = await Promise.all(files.map(file => fileOps.readFile(file).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  })));
  const published = [];
  try {
    for (let i = 0; i < files.length; i++) await fileOps.writeFile(temporary[i], payloads[i], { flag: "wx", flush: true });
    for (let i = 0; i < files.length; i++) {
      await fileOps.rename(temporary[i], files[i]);
      published.push(i);
    }
  } catch (error) {
    // Restore original bytes on an ordinary publication error. Never stamp
    // a failed collection as a fresh catalogue or delete unrelated mirrors.
    for (const i of published.reverse()) {
      if (previous[i] === null) await fileOps.rm(files[i], { force: true });
      else {
        await fileOps.writeFile(temporary[i], previous[i], { flush: true });
        await fileOps.rename(temporary[i], files[i]);
      }
    }
    throw error;
  } finally {
    await Promise.allSettled(temporary.map(file => fileOps.rm(file, { force: true })));
  }
}

export async function bakeCatalogue({ queries = ["เชียงใหม่"], outputDir = ROOT, listOptions = {}, now = () => new Date(), fileOps = fs } = {}) {
  if (!Array.isArray(queries) || queries.length === 0 || queries.some(q => typeof q !== "string" || !q.trim())) throw new Error("catalogue queries are required");
  const packages = new Map();
  for (const query of queries) {
    const rows = await listAll(query, listOptions);
    if (rows.length === 0) throw new Error(`empty catalogue search for "${query}"; existing catalogue preserved`);
    for (const pkg of rows) packages.set(pkg.id || pkg.name, pkg);
  }
  // This is the completed catalogue-fetch clock, not a dataset observation.
  const generatedAt = now().toISOString();
  const datasets = [...packages.values()].map(pkg => normalise(pkg, generatedAt));
  const index = { generatedAt, queries, totalDatasets: datasets.length, fetched: 0, failed: 0, metadataOnly: true, datasets };
  await publish(outputDir, index, fileOps);
  return index;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some(arg => !["--both", "--en"].includes(arg)) || (args.includes("--both") && args.includes("--en"))) {
    console.error("Usage: node scripts/list-datagoth-cnx.mjs [--both | --en]");
    process.exitCode = 1;
  } else {
    const queries = args.includes("--both") ? ["เชียงใหม่", "Chiang Mai"] : args.includes("--en") ? ["Chiang Mai"] : ["เชียงใหม่"];
    bakeCatalogue({ queries }).then(index => console.log(`[list] ${index.totalDatasets} metadata entries written; no resource bytes fetched.`)).catch(error => {
      console.error("[list] catalogue not refreshed:", error.message);
      process.exitCode = 1;
    });
  }
}
