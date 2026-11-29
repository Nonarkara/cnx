import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchCnxGistdaPm25 } from "./gistda-pm25";

const NOW = Date.parse("2026-11-29T16:27:00Z");
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => vi.useRealTimers());

const payload = {
  status: 200,
  data: {
    pm25: 0, pm25Avg24hrs: 8, pm25_aqi: 0,
    loc: { loctext: "เชียงใหม่", loctext_en: "Chiang Mai", ap_tn: "เมือง", ap_en: "Mueang" },
    graphHistory24hrs: [[0, "2026-11-29T16:00:00Z"]],
    pm25_amphoe: [{ ap_tn: "เมือง", ap_en: "Mueang", ap_idn: 5001, pm25: 0, pm25Avg24hr: 8, dt: "2026-11-29T16:00:00Z" }],
  },
};
const responding = (body: unknown, status = 200) => vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe("GISTDA evidence contract", () => {
  it("keeps an upstream outage unknown instead of manufacturing clean air and fresh districts", async () => {
    for (const fetcher of [responding({}, 503), responding({ data: { pm25_aqi: 0 } }), vi.fn<typeof fetch>().mockRejectedValue(new Error("timeout"))]) {
      const data = await fetchCnxGistdaPm25(fetcher);
      expect(data).toMatchObject({ provenance: "unavailable", pm25: null, pm25Aqi: null, severity: "unknown", observedAt: null, amphoe: [], history24h: [], provinceAveragePm25: null, worstAmphoe: null });
      expect(data.provenanceNote).toContain("not an all-clear");
    }
  });
  it("preserves valid zero estimates and source observation time", async () => {
    const data = await fetchCnxGistdaPm25(responding(payload));
    expect(data).toMatchObject({ provenance: "live", pm25: 0, pm25Aqi: 0, observedAt: "2026-11-29T16:00:00.000Z", provinceAveragePm25: 0 });
    expect(data.amphoe).toHaveLength(1);
  });
  it("does not guess an observation timezone or replace missing district coverage with zero", async () => {
    const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, graphHistory24hrs: [[0, "2026-10-01 17:00:00"]], pm25_amphoe: [] } }));
    expect(data.observedAt).toBeNull();
    expect(data.provinceAveragePm25).toBeNull();
    expect(data.worstAmphoe).toBeNull();
  });
  it("rejects invalid current values and removes impossible district concentrations", async () => {
    const missing = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25: -1 } }));
    expect(missing).toMatchObject({ pm25: null, severity: "unknown" });
    expect(missing.amphoe).toHaveLength(1);
    const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: [{ ...payload.data.pm25_amphoe[0], pm25: -1 }] } }));
    expect(data.amphoe).toEqual([]);
    expect(data.provinceAveragePm25).toBeNull();
  });
});

it("does not borrow an older eligible history clock when the newest source sample is future", async () => {
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25: 30.5047, graphHistory24hrs: [[12, "2026-11-29T16:00:00Z"], [30.5047, "2026-11-29T23:00:00Z"]], pm25_amphoe: Array.from({length:25},(_,i)=>({...payload.data.pm25_amphoe[0],ap_idn:5001+i,dt:"2026-11-29T23:00:00Z"})) } }));
  expect(data).toMatchObject({ provenance: "unavailable", observedAt: null, pm25: null, severity: "unknown", amphoe: [], provinceAveragePm25: null });
  expect(data.provenanceNote).toContain("clock validation");
});

it("does not hide a future source clock just because its PM value is invalid", async () => {
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, graphHistory24hrs: [[0, "2026-11-29T16:00:00Z"], [-1, "2026-11-29T23:00:00Z"]], pm25_amphoe: [] } }));
  expect(data).toMatchObject({ provenance: "unavailable", pm25: null, observedAt: null, severity: "unknown" });
});
it.each([null, "2026-11-29 16:00:00", "invalid", "2026-11-29T12:00:00Z", "2026-11-29T23:00:00Z"])("rejects unverifiable local time %s without inventing a current value", async stamp => {
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, graphHistory24hrs: [[0, stamp]], pm25_amphoe: [] } }));
  expect(data).toMatchObject({ provenance: "unavailable", pm25: null, pm25Aqi: null, observedAt: null, severity: "unknown", history24h: [] });
  expect(data.provenanceNote).toContain("clock validation");
});
it("does not associate a current value with a different newest history value", async () => {
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25: 9, pm25_amphoe: [] } }));
  expect(data.pm25).toBeNull(); expect(data.provenance).toBe("unavailable");
});
it("preserves valid local estimates while excluding future, stale, unzoned and fractional-ID districts", async () => {
  const district = payload.data.pm25_amphoe[0];
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: [
    district, { ...district, ap_idn: 5002, pm25: 10 },
    { ...district, ap_idn: 5003, pm25: 999, dt: "2026-11-29T23:00:00Z" },
    { ...district, ap_idn: 5004, pm25: 999, dt: "2026-11-29T12:00:00Z" },
    { ...district, ap_idn: 5005, pm25: 999, dt: "2026-11-29 16:00:00" },
    { ...district, ap_idn: 5006.5, pm25: 999 },
  ] } }));
  expect(data).toMatchObject({ provenance: "live", pm25: 0, pm25Aqi: 0, observedAt: "2026-11-29T16:00:00.000Z", provinceAveragePm25: 5 });
  expect(data.amphoe.map(district => district.ap_idn)).toEqual([5002, 5001]);
  expect(data.worstAmphoe?.pm25).toBe(10);
});
it("keeps valid districts independently when the local source clock is invalid", async () => {
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, graphHistory24hrs: [[0, "2026-11-29T23:00:00Z"]] } }));
  expect(data).toMatchObject({ provenance: "live", pm25: null, pm25Aqi: null, severity: "unknown", history24h: [], provinceAveragePm25: 0, observedAt: "2026-11-29T16:00:00.000Z" });
  expect(data.amphoe[0].dt).toBe("2026-11-29T16:00:00Z");
});
it("does not backdate or score all-future districts when the local estimate is valid", async () => {
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: Array.from({length:25},(_,i)=>({...payload.data.pm25_amphoe[0],ap_idn:5001+i,dt:"2026-11-29T23:00:00Z"})) } }));
  expect(data).toMatchObject({ provenance: "live", pm25: 0, amphoe: [], provinceAveragePm25: null, worstAmphoe: null });
});
it("counts each district once, retaining the newest valid timestamp", async () => {
  const district = payload.data.pm25_amphoe[0];
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: [
    { ...district, pm25: 30, dt: "2026-11-29T15:00:00Z" }, { ...district, pm25: 10 }, { ...district, ap_idn: 5002, pm25: 20 },
  ] } }));
  expect(data.amphoe).toHaveLength(2); expect(data.provinceAveragePm25).toBe(15);
});
it("keeps network failures sanitized and distinct from clock validation", async () => {
  const data = await fetchCnxGistdaPm25(vi.fn<typeof fetch>().mockRejectedValue(new Error("private-token-and-payload")));
  expect(data.provenanceNote).not.toContain("private-token");
  expect(data.provenanceNote).not.toContain("clock validation");
});

it("publishes only documented district fields, never upstream debug data", async () => {
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: [{ ...payload.data.pm25_amphoe[0], privateDebug: "synthetic-private-value", raw: { token: "synthetic" } }] } }));
  expect(Object.keys(data.amphoe[0]).sort()).toEqual(["ap_tn", "ap_en", "ap_idn", "pm25", "pm25Avg24hr", "dt", "severity"].sort());
  expect(JSON.stringify(data)).not.toContain("synthetic-private-value");
});
it("resolves an older duplicate conflict independently of publisher row order", async () => {
  const district = payload.data.pm25_amphoe[0];
  const oldA = { ...district, pm25: 30, dt: "2026-11-29T15:00:00Z" };
  const oldB = { ...oldA, pm25: 40 };
  const newest = { ...district, pm25: 10 };
  for (const rows of [[oldA, oldB, newest], [newest, oldB, oldA], [oldA, newest, oldB], [oldB, oldA, newest], [newest, oldA, oldB], [oldB, newest, oldA]]) {
    const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: rows } }));
    expect(data.amphoe).toHaveLength(1);
    expect(data.provinceAveragePm25).toBe(10);
  }
});
it("does not borrow an older district clock when its newest publisher row is future", async () => {
  const district = payload.data.pm25_amphoe[0];
  for (const rows of [[district, { ...district, dt: "2026-11-29T23:00:00Z" }], [{ ...district, dt: "2026-11-29T23:00:00Z" }, district]]) {
    const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: rows } }));
    expect(data.amphoe).toEqual([]);
    expect(data.provinceAveragePm25).toBeNull();
  }
});
it("leaves equal-newest conflicting district estimates unknown", async () => {
  const district = payload.data.pm25_amphoe[0];
  const data = await fetchCnxGistdaPm25(responding({ ...payload, data: { ...payload.data, pm25_amphoe: [district, { ...district, pm25: 10 }] } }));
  expect(data.amphoe).toEqual([]);
});
