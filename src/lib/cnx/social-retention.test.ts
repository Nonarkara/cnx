import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOOGLE_NEWS_EN, GOOGLE_NEWS_TH, RELAYED_FEEDS, SOCIAL_RSS_KV_KEY } from "./social-feeds";

const backing = vi.hoisted(() => new Map<string, string>());
const kv = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => backing.get(key) ?? null),
  put: vi.fn(async (key: string, value: string) => { backing.set(key, value); }),
}));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: async () => ({ env: { CNX_FLIGHTS_KV: kv } }) }));
const NOW = Date.parse("2026-11-30T01:00:00Z");
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const rss = (name: string) => `<rss><channel><item><title>Chiang Mai ${name}</title><link>https://news.test/${name}</link><pubDate>Mon, 30 Nov 2026 00:00:00 GMT</pubDate></item></channel></rss>`;
const post = (body: unknown, secret = "unit-test-secret") => new Request("https://test/api/cnx/social/ingest", {method: "POST", headers: {"x-relay-secret": secret}, body: JSON.stringify(body)});
let social: typeof import("./social");
let POST: typeof import("../../app/api/cnx/social/ingest/route")["POST"];
beforeEach(async () => {
  vi.resetModules(); backing.clear(); vi.clearAllMocks();
  vi.stubEnv("CNX_FLIGHTS_RELAY_SECRET", "unit-test-secret");
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("rate limited", {status: 429})));
  social = await import("./social");
  POST = (await import("../../app/api/cnx/social/ingest/route")).POST;
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const held = () => JSON.parse(backing.get(SOCIAL_RSS_KV_KEY)!);

describe("durable per-source social retention", () => {
  it("survives a partial push and a cold reader without resetting old clocks or retrying upstreams", async () => {
    const first = {generatedAt: at(-10), feeds: {[GOOGLE_NEWS_TH]: rss("thai"), [GOOGLE_NEWS_EN]: rss("english")}, gdelt: '{"articles":[]}'};
    expect((await POST(post(first))).status).toBe(200);
    expect((await POST(post({generatedAt: at(0), feeds: {[RELAYED_FEEDS[2]]: rss("other")}}))).status).toBe(200);
    const saved = held();
    expect(saved.feedGeneratedAt[GOOGLE_NEWS_TH]).toBe(at(-10));
    expect(saved.feedGeneratedAt[GOOGLE_NEWS_EN]).toBe(at(-10));
    expect(saved.gdeltGeneratedAt).toBe(at(-10));
    expect(saved.generatedAt).toBe(at(0));
    expect((await POST(post(first))).status).toBe(409);
    expect(held()).toEqual(saved);
    const result = await social.fetchCnxSocial();
    expect(result.counts).toEqual({th: 1, en: 1});
    expect(fetch).not.toHaveBeenCalled();
    expect(kv.put).toHaveBeenCalledTimes(2);
  });

  it("expires carried sources across repeated partial batches rather than rejuvenating them", () => {
    const first = {generatedAt: at(-10), feeds: {[GOOGLE_NEWS_TH]: rss("thai")}, gdelt: '{"articles":[]}'};
    const second = social.mergeSocialRss({generatedAt: at(0), feeds: {[GOOGLE_NEWS_EN]: rss("english")}}, first, NOW);
    const third = social.mergeSocialRss({generatedAt: at(11), feeds: {[GOOGLE_NEWS_EN]: rss("new")}}, second, NOW + 11 * 60_000);
    expect(third.feeds[GOOGLE_NEWS_TH]).toBeUndefined();
    expect(third.gdelt).toBeUndefined();
    expect(first.feeds[GOOGLE_NEWS_TH]).toBe(rss("thai"));
  });

  it("does not replace a newer individual source with an older source-stamped copy", () => {
    const result = social.mergeSocialRss({generatedAt: at(0), feeds: {[GOOGLE_NEWS_TH]: rss("old")}, feedGeneratedAt: {[GOOGLE_NEWS_TH]: at(-15)}},
      {generatedAt: at(-5), feeds: {[GOOGLE_NEWS_TH]: rss("newer")}}, NOW);
    expect(result.feeds[GOOGLE_NEWS_TH]).toBe(rss("newer"));
    expect(result.feedGeneratedAt?.[GOOGLE_NEWS_TH]).toBe(at(-5));
  });

  it("makes RSS and GDELT readers reject expired source clocks even when the batch clock is current", async () => {
    backing.set(SOCIAL_RSS_KV_KEY, JSON.stringify({generatedAt: at(0), feeds: {[GOOGLE_NEWS_TH]: rss("thai"), [GOOGLE_NEWS_EN]: rss("english")},
      feedGeneratedAt: {[GOOGLE_NEWS_TH]: at(-21), [GOOGLE_NEWS_EN]: at(-21)}, gdelt: '{"articles":[]}', gdeltGeneratedAt: at(-21)}));
    const result = await social.fetchCnxSocial();
    expect(result.items).toEqual([]);
    expect(result.provenance).toBe("unavailable");
    expect(result.sources?.googleNewsTh.state).toBe("failed");
    expect(result.sources?.googleNewsEn.state).toBe("failed");
    expect(result.sources?.gdelt.state).toBe("failed");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("accepts legacy payloads and rejects orphan, invalid and post-batch source clocks", () => {
    const body = {generatedAt: at(0), feeds: {[GOOGLE_NEWS_TH]: rss("thai")}};
    expect(social.isSocialRssPayload(body)).toBe(true);
    for (const feedGeneratedAt of [{"https://other.test": at(-1)}, {[GOOGLE_NEWS_TH]: "bad"}, {[GOOGLE_NEWS_TH]: at(1)}]) {
      expect(social.isSocialRssPayload({...body, feedGeneratedAt})).toBe(false);
    }
    expect(social.isSocialRssPayload({...body, gdeltGeneratedAt: at(0)})).toBe(false);
  });

  it("gives incoming feeds first claim on the byte budget and skips oversized retained copies", () => {
    const large = "<rss>" + "x".repeat(449_000) + "</rss>";
    const result = social.mergeSocialRss({generatedAt: at(0), feeds: {[RELAYED_FEEDS[2]]: large}},
      {generatedAt: at(-10), feeds: {[GOOGLE_NEWS_TH]: large, [GOOGLE_NEWS_EN]: large}}, NOW);
    expect(result.feeds[RELAYED_FEEDS[2]]).toBe(large);
    expect(result.feeds[GOOGLE_NEWS_TH]).toBe(large);
    expect(result.feeds[GOOGLE_NEWS_EN]).toBeUndefined();
    expect(new TextEncoder().encode(JSON.stringify(result)).byteLength).toBeLessThanOrEqual(1_048_576);
    expect(social.isSocialRssPayload(result)).toBe(true);
  });

  it("keeps a previously accepted incoming batch just below 1 MB accepted without added current-source metadata", async () => {
    const large = "<rss>" + "x".repeat(449_000) + "</rss>";
    const body = {generatedAt: at(0), feeds: {[GOOGLE_NEWS_TH]: large, [GOOGLE_NEWS_EN]: large}, gdelt: ""};
    body.gdelt = "x".repeat(1_048_575 - new TextEncoder().encode(JSON.stringify(body)).byteLength);
    expect(new TextEncoder().encode(JSON.stringify(body)).byteLength).toBe(1_048_575);
    backing.set(SOCIAL_RSS_KV_KEY, JSON.stringify({generatedAt: at(-10), feeds: {[RELAYED_FEEDS[2]]: rss("other")}}));
    expect((await POST(post(body))).status).toBe(200);
    expect(held().feeds[GOOGLE_NEWS_TH]).toBe(large);
    expect(held().feeds[GOOGLE_NEWS_EN]).toBe(large);
    expect(held().feeds[RELAYED_FEEDS[2]]).toBeUndefined();
    expect(held().feedGeneratedAt).toBeUndefined();
  });

  it("authenticates before reading or merging held data", async () => {
    expect((await POST(post({generatedAt: at(0), feeds: {[GOOGLE_NEWS_TH]: rss("thai")}}, "wrong"))).status).toBe(401);
    expect(kv.get).not.toHaveBeenCalled(); expect(kv.put).not.toHaveBeenCalled();
  });

  it("does not carry a previously poisoned future envelope into a repaired batch", async () => {
    backing.set(SOCIAL_RSS_KV_KEY, JSON.stringify({generatedAt: at(60), feeds: {[GOOGLE_NEWS_TH]: rss("future")}}));
    expect((await POST(post({generatedAt: at(0), feeds: {[GOOGLE_NEWS_EN]: rss("english")}}))).status).toBe(200);
    expect(held().feeds[GOOGLE_NEWS_TH]).toBeUndefined();
  });

  it("keeps the ingest timestamp and size boundaries after a custom merge", async () => {
    const {ingestRelayJson} = await import("./relay-kv");
    const body = {generatedAt: at(0), feeds: {[GOOGLE_NEWS_TH]: rss("thai")}};
    expect((await ingestRelayJson(post(body), SOCIAL_RSS_KV_KEY, social.isSocialRssPayload, 600,
      incoming => ({...incoming, generatedAt: at(1)}))).status).toBe(422);
    const large = "<rss>" + "x".repeat(449_000) + "</rss>";
    expect((await ingestRelayJson(post(body), SOCIAL_RSS_KV_KEY, social.isSocialRssPayload, 600,
      incoming => ({...incoming, feeds: Object.fromEntries(RELAYED_FEEDS.slice(0, 3).map(url => [url, large]))}))).status).toBe(413);
    expect(kv.put).not.toHaveBeenCalled();
  });
});
