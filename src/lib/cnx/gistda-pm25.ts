// CNX PM2.5 — GISTDA / Longdo map.longdo.com endpoint.
//
// Single endpoint, parameterised by lat/lng, returns a single
// location's PM2.5 (current + 24h avg) plus the province-wide
// `pm25_amphoe` array — every district's current PM2.5 + 24-hour
// average in one call. This is the primary "AQI by district" feed
// the dashboard uses.
//
// The amphoe array is the keystone: the dashboard renders a row per
// amphoe with the colour-ramped PM2.5 + 24h trend, so the governor
// sees "which district is haze-affected today" at a glance.
//
// China-side AQI (aqicn.org) is also proxied here for the same lat/lng
// via the pm25_cn endpoint. Both endpoints are free, no auth.

import { CNX_PROVINCE } from "./config";
import type { SeverityLevel } from "../../types/cnx";

const GISTDA_BASE = "https://map.longdo.com/ws/etc/gistda_pm25_by_location";
const CN_AQI_BASE = "https://map.longdo.com/getaqicn.php";

function severityForPm25(pm: number): SeverityLevel {
  if (pm < 25) return "good";
  if (pm < 50) return "watch";
  if (pm < 90) return "alert";
  return "critical";
}

export interface CnAmphoe {
  /** Thai name, e.g. แม่ริม */
  ap_tn: string;
  /** English / romanised name, e.g. Mae Rim */
  ap_en: string;
  /** CNX amphoe ID 5001–5025 */
  ap_idn: number;
  /** Current PM2.5 µg/m³ */
  pm25: number;
  /** 24-hour rolling average PM2.5 µg/m³ */
  pm25Avg24hr: number;
  /** ISO time the reading was issued */
  dt: string;
  /** Severity colour band derived from current PM2.5 */
  severity: SeverityLevel;
}

export interface CnPm25HistoryPoint {
  pm25: number;
  ts: string;
}

export interface GistdaPm25Response {
  generatedAt: string;
  location: { lat: number; lon: number };
  locName: { th: string; en: string; ap_th: string; ap_en: string };
  provenance: "live" | "unavailable";
  provenanceNote: string | null;
  observedAt: string | null;
  pm25: number | null;
  pm25Avg24hrs: number | null;
  pm25Aqi: number | null;
  severity: SeverityLevel;
  history24h: CnPm25HistoryPoint[];
  amphoe: CnAmphoe[];
  provinceAveragePm25: number | null;
  worstAmphoe: CnAmphoe | null;
}

interface RawData {
  pm25: number;
  pm25Avg24hrs: number;
  pm25_aqi: number;
  graphHistory24hrs: [number, string][];
  loc: { loctext: string; loctext_en: string; ap_tn: string; ap_en: string };
  pm25_amphoe: {
    ap_tn: string;
    ap_en: string;
    ap_idn: number;
    pm25: number;
    pm25Avg24hr: number;
    dt: string;
  }[];
}

interface RawResponse {
  status: number;
  data?: RawData;
}

function validPm(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

// Match the district feed's declared three-hour freshness SLO. A zoned
// timestamp is required; publisher clock mistakes are never timezone-repaired.
const MAX_OBSERVATION_AGE_MS = 3 * 60 * 60_000;
function sourceTime(value: unknown): number | null {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : null;
}
function currentTime(at: number | null, now: number): at is number {
  return at !== null && at <= now + 5 * 60_000 && now - at <= MAX_OBSERVATION_AGE_MS;
}

export async function fetchCnxGistdaPm25(fetchImpl: typeof fetch = fetch): Promise<GistdaPm25Response> {
  // Anchor the lookup at Chiang Mai old-city center (Phra Singh).
  const lat = CNX_PROVINCE.center.latitude;
  const lon = CNX_PROVINCE.center.longitude;
  try {
    const res = await fetchImpl(`${GISTDA_BASE}?lat=${lat}&lng=${lon}`, {
      headers: { Accept: "application/json", "User-Agent": "cnx-dashboard/1.0 (cnx.nonarkara.org)" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error(`gistda ${res.status}`);
    const json = (await res.json()) as RawResponse;
    if (json.status !== 200 || !json.data) {
      throw new Error(`gistda status ${json.status}`);
    }
    const d = json.data;
    const now = Date.now();
    const history = Array.isArray(d.graphHistory24hrs) ? d.graphHistory24hrs : [];
    // Select the newest SOURCE clock before rejecting dates or PM values.
    // Otherwise an older eligible sample can falsely date d.pm25 as current.
    const clocks = history.map(point => Array.isArray(point) ? sourceTime(point[1]) : null);
    const latest = clocks.length && clocks.every((at): at is number => at !== null) ? Math.max(...clocks) : null;
    const latestSamples = history.filter((_, i) => clocks[i] === latest);
    const localVerified = validPm(d.pm25) && Boolean(d.loc) && currentTime(latest, now)
      && latestSamples.every(point => validPm(point[0]) && point[0] === d.pm25);
    const history24h = localVerified ? history.filter(point => validPm(point[0])).map(([pm25, ts]) => ({ pm25, ts })) : [];
    const districts = Array.isArray(d.pm25_amphoe) ? d.pm25_amphoe : [];
    const byId = new Map<number, { at: number; row: RawData["pm25_amphoe"][number]; conflict: boolean }>();
    const unknownClockIds = new Set<number>();
    for (const district of districts) {
      if (!district || !Number.isInteger(district.ap_idn) || district.ap_idn < 5001 || district.ap_idn > 5025) continue;
      const at = sourceTime(district.dt);
      if (at === null) { unknownClockIds.add(district.ap_idn); continue; }
      const existing = byId.get(district.ap_idn);
      // Keep the newest publisher row before checking eligibility, so a future
      // or invalid newest value cannot be replaced with an older safe-looking one.
      if (!existing || at > existing.at) {
        byId.set(district.ap_idn, { at, row: district, conflict: false });
      } else if (at === existing.at
        && (existing.row.pm25 !== district.pm25 || existing.row.pm25Avg24hr !== district.pm25Avg24hr)) {
        existing.conflict = true;
      }
    }
    const amphoe: CnAmphoe[] = [];
    for (const [id, { at, row, conflict }] of byId) {
      if (unknownClockIds.has(id) || conflict || !currentTime(at, now) || !validPm(row.pm25) || !validPm(row.pm25Avg24hr)) continue;
      amphoe.push({
        ap_tn: row.ap_tn, ap_en: row.ap_en, ap_idn: row.ap_idn,
        pm25: row.pm25, pm25Avg24hr: row.pm25Avg24hr, dt: row.dt,
        severity: severityForPm25(row.pm25),
      });
    }
    amphoe.sort((a, b) => b.pm25 - a.pm25);
    const provinceAvg = amphoe.length ? amphoe.reduce((sum, district) => sum + district.pm25, 0) / amphoe.length : null;
    const observedAt = localVerified ? new Date(latest!).toISOString()
      : amphoe.length ? new Date(Math.max(...amphoe.map(district => Date.parse(district.dt)))).toISOString() : null;
    const provenanceNote = !localVerified
      ? "GISTDA local clock validation failed: no verified recent zoned time matching the latest source value. Only independently time-verified district estimates, if any, are shown; missing estimates are not an all-clear."
      : amphoe.length < districts.length
        ? "GISTDA district clock/value validation excluded unverifiable, stale, future or duplicate rows; omitted districts are unknown, not clean air."
        : null;
    return {
      generatedAt: new Date().toISOString(),
      location: { lat, lon },
      locName: {
        th: d.loc?.loctext ?? "เชียงใหม่",
        en: d.loc?.loctext_en ?? "Chiang Mai",
        ap_th: d.loc?.ap_tn ?? "เมืองเชียงใหม่",
        ap_en: d.loc?.ap_en ?? "Mueang Chiang Mai",
      },
      provenance: localVerified || amphoe.length > 0 ? "live" : "unavailable",
      provenanceNote,
      observedAt,
      pm25: localVerified ? d.pm25 : null,
      pm25Avg24hrs: localVerified && validPm(d.pm25Avg24hrs) ? d.pm25Avg24hrs : null,
      pm25Aqi: localVerified && validPm(d.pm25_aqi) ? d.pm25_aqi : null,
      severity: localVerified ? severityForPm25(d.pm25) : "unknown",
      history24h,
      amphoe,
      provinceAveragePm25: provinceAvg === null ? null : Math.round(provinceAvg * 10) / 10,
      worstAmphoe: amphoe[0] ?? null,
    };
  } catch {
    return {
      generatedAt: new Date().toISOString(),
      location: { lat, lon },
      locName: { th: "เชียงใหม่", en: "Chiang Mai", ap_th: "เมืองเชียงใหม่", ap_en: "Mueang Chiang Mai" },
      provenance: "unavailable",
      provenanceNote: "GISTDA district air readings are unavailable. Check the current DustBoy sensors or Air4Thai; missing readings are not an all-clear.",
      observedAt: null,
      pm25: null,
      pm25Avg24hrs: null,
      pm25Aqi: null,
      severity: "unknown",
      history24h: [],
      amphoe: [],
      provinceAveragePm25: null,
      worstAmphoe: null,
    };
  }
}

/** Province-wide CN AQI (aqicn.org) for the same lat/lng — useful
 *  for cross-checking the GISTDA reading against the Chinese AQI
 *  network when imported data is suspected. */
export async function fetchCnxCnAqi(): Promise<{
  center: { lat: number; lon: number; aqi?: number; pm25?: number };
  bbox: { lat: number; lon: number; aqi?: number; pm25?: number }[];
}> {
  const url = new URL(CN_AQI_BASE);
  url.searchParams.set("locale", "th");
  url.searchParams.set("minlat", String(CNX_PROVINCE.bbox.south));
  url.searchParams.set("maxlat", String(CNX_PROVINCE.bbox.north));
  url.searchParams.set("minlon", String(CNX_PROVINCE.bbox.west));
  url.searchParams.set("maxlon", String(CNX_PROVINCE.bbox.east));
  try {
    const res = await fetch(url.toString(), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return { center: { lat: CNX_PROVINCE.center.latitude, lon: CNX_PROVINCE.center.longitude }, bbox: [] };
    const json = (await res.json()) as { result?: { id: string; location: { lat: string; lon: string }; aqi_value?: string; pm25?: string }[] };
    const points = (json.result ?? []).map((r) => ({
      lat: parseFloat(r.location.lat),
      lon: parseFloat(r.location.lon),
      aqi: r.aqi_value ? parseFloat(r.aqi_value) : undefined,
      pm25: r.pm25 ? parseFloat(r.pm25) : undefined,
    }));
    const center = points.find(
      (p) =>
        Math.abs(p.lat - CNX_PROVINCE.center.latitude) < 0.1 &&
        Math.abs(p.lon - CNX_PROVINCE.center.longitude) < 0.1,
    ) ?? points[0];
    return { center: { lat: center?.lat ?? CNX_PROVINCE.center.latitude, lon: center?.lon ?? CNX_PROVINCE.center.longitude, aqi: center?.aqi, pm25: center?.pm25 }, bbox: points };
  } catch {
    return { center: { lat: CNX_PROVINCE.center.latitude, lon: CNX_PROVINCE.center.longitude }, bbox: [] };
  }
}