// CNX — measured river levels on the Ping, via ThaiWater v3.
//
// WHAT THIS IS
// ------------
// The flood axis of this board was, for its whole life, a scenario. The
// module header in `flood.ts` blamed a missing upstream key and named
// `water.rid.go.th` as the source. Both halves of that were wrong, and
// the way they were wrong is worth recording:
//
//   * `api-v3.thaiwater.net/api/v1/thaiwater30` is NOT a dead service.
//     Probing the bare path returns `404 Request to an unknown service`,
//     which reads exactly like a renamed endpoint. It is not: the router
//     dispatches on the FULL sub-path, so `/api/v1/thaiwater30` alone is
//     unroutable while `/api/v1/thaiwater30/public/waterlevel` answers
//     200 with the national realtime feed. The name was always right.
//   * The feed needs NO KEY. Every endpoint this board reads is under
//     `/public/` or `/frontend/shared/`, the same ones the public
//     website calls from a browser with no credential. `flood.ts` was
//     wrong that a key was required, and `water.rid.go.th` was a 1996
//     HTML frameset that was never an API.
//
// The correct list of endpoints was not guessed. It was read out of the
// site's own JavaScript bundle (`www.thaiwater.net/dist/js/app.chunk.js`,
// 7.6 MB), which enumerates the paths the public site itself calls. That
// is the difference between a service that looks dead and a service that
// was being addressed wrongly.
//
// WHAT WE ACTUALLY GET
// -------------------
// `GET /public/waterlevel?province_code=50` returns the gauges in
// Chiang Mai province that reported a reading. Measured 2026-10-02:
//
//   - 46 rows, all distinct station ids, all present in the province's
//     own station catalogue (`frontend/shared/station_all`, 627 records).
//   - 43 of the 46 are in the Ping basin (basin_code 6); 8 are on the
//     Ping mainstem, north-to-south from Chiang Dao down to Hot.
//   - Agencies: RID 23, FOP 12, HII 8, EGAT 3.
//   - Every row carries a real observation time in ICT, and a real
//     height above mean sea level. Freshest 19 min, stalest 7 h at the
//     time of measurement.
//   - Consecutive calls 90 s apart moved 8 levels by ±0.02 m, which is
//     what live instruments do and what a static fixture does not.
//
// POPULATION DISCIPLINE
// --------------------
// The 46 is NOT "the number of gauges in Chiang Mai", and this module
// must never report it as such. It is the subset that reported a reading
// at the moment of the call. The telemetry catalogue for the same province
// (`frontend/shared/tele_canal_station?province_code=50`) lists 128
// stations, which sounds like the denominator for a coverage fraction —
// and it is not, and this cost a wrong sentence once.
//
// The catalogue endpoint returns **no basin field at all**. Verified
// against the live payload: `station_id, station_name, station_old_code,
// lat, long, geocode, province/amphoe/tumbon, agency_id, station_type,
// hydro_id, qmax`. So there is no way to ask it how many *Ping* gauges the
// province has, and "43 of 128 Ping stations reported" is not a sentence
// this data can support.
//
// The first draft of this module said "85 of the province's 128 telemetry
// stations reported nothing", which is FALSE: most of those 85 are Kok
// and Chao Phraya stations that were never in scope and were never
// expected to report here. Subtracting across two populations is how a
// number comes out plausible and wrong. The catalogue is now reported as
// context only, and the coverage claim is exactly what the data supports:
// N Ping-basin gauges reported.
//
// THE NUMBERS ARE STRINGS, AND THE SHAPES ARE NOT UNIFORM
// -------------------------------------------------------
// `waterlevel_msl` is `"301.78"`, a string, on all 46 rows.
// `waterlevel_m` (height above station zero) is `null` on all 46 — a
// field that looks like the one you want and is empty. An earlier draft
// of the audit that counted `typeof === "number"` reported "0 of 46
// present" and would have concluded the feed was empty. It was the
// probe that was wrong, not the river.
//
// `river_name` is a bare string on 38 rows and `null` on 8, while
// `basin`, `station_name`, `agency` and `geocode` are all bilingual
// `{th,en}` objects. `station_name` is an object on all 46 but `en` is
// missing on some. Every accessor in this module therefore tolerates
// both shapes. A parser written against the first row alone would throw
// on exactly the rows that matter most.
//
// A NOTE ON `situation_level`
// ---------------------------
// The feed returns an integer 1-4 per gauge. This module does NOT
// interpret it, and the reason is concrete rather than cautious:
//
//   - Across all 46 rows the ranges overlap. `situation_level` 4 appears
//     at 0.88 m below bank (Chiang Dao) and at 3.19 m below bank (Ban
//     Sop Soi). Level 2 appears at 7.84 m below bank. It is not a
//     monotone function of height, so it cannot be a bank class read
//     off the level.
//   - Every one of the 46 rows carries `diff_wl_bank_text` of
//     "ต่ำกว่าตลิ่ง" (below bank). If the integer were the flood class
//     the governor recognises, all 46 would be the same class. They
//     are not.
//   - The site's own 7.6 MB bundle mentions `situation_level` exactly
//     once, as a `zIndexOffset` multiplier. It is a map-draw-order
//     hint, not a documented severity scale.
//
// So the integer is passed through as `sourceSituationCode` and labelled
// as an undocumented upstream code. Severity on this board is derived
// from the bank geometry the feed actually publishes, below, and is
// marked as OUR reading. Where the source publishes a real threshold
// (`critical_level_msl`) we show that number itself and say whose it is.
//
// THE ONE REAL THRESHOLD
// ----------------------
// Exactly one of the 46 stations publishes an official critical level:
// P.1 สะพานนวรัฐ (Nawarat Bridge), the station this board has used for
// its scenario bank-full figure since the beginning. It publishes
// `critical_level_msl: 304.2` and `critical_level_m: 3.7`, and its
// `offset` is 300.5, so 300.5 + 3.7 = 304.2 — the two published forms
// agree with each other, which is a checkable consistency property and
// not an assumption. At the measured 301.78 that is 2.42 m of headroom,
// which is also exactly the `diff_wl_bank` the feed reports, because
// `diff_wl_bank == min_bank - waterlevel_msl` on all 46 rows
// (verified arithmetically, 46/46 consistent, 0 skipped).
//
// That means our scenario's "~3.5 m bank-full at Nawarat" was in the
// right neighbourhood of a real published 3.7 m. It is still a guess
// and it is still being replaced by the published figure, but it is
// worth knowing it was not wildly wrong.
//
// TERMS
// -----
// The site's footer reads "Copyright © 2024 Hydro - Informatics
// Institute, All rights reserved." and the data centre is the National
// Hydroinformatics Data Center (สทนช., Office of the National Water
// Command). The underlying observations belong to RID, FOP, HII and
// EGAT. No open licence is published for this feed, so none is claimed.
// Credit names the publisher and every contributing agency; the legal
// block states intended use and terms-as-published. Read the way the
// camera wall is read: we link, we do not mirror, and we do not assert
// a permission nobody granted.
//
// POLL CADENCE
// ------------
// 10 minutes. The source publishes on the order of 20-40 min per
// station and pushes nothing, so a faster poll would re-read the same
// numbers. A slower poll would age the newest reading. The cost of a
// pull-based feed is that a gauge's freshness is bounded by the TTL,
// which is why the response carries `observedAt` per gauge and the
// panel ages each one separately — four of the 46 were already 7 hours
// old while the rest were under an hour, and that spread is shown
// rather than flattened.

// THE RELAY TIER
// --------------
// This direct read is tier 2. Tier 1 is the relay's copy: the same
// launchd process that pushes flights (scripts/relay-flights.mjs) also
// reads ThaiWater from this building's residential IP — where the 429
// above does not apply — and pushes the RAW envelope into KV
// (river-level-kv.ts), which fetchRiverLevel reads FIRST. The
// projection, severity bands and note still run here, in the same pure
// functions, so the relay cannot push numbers that bypass the
// bank-geometry methodology — the same trust boundary as the flights
// relay's. A copy older than 45 min falls back to this direct read;
// from the edge that 429s, and the axis goes blind — honestly, with the
// reason naming the throttle.

import { isCurrentGaugeReading } from "./verdict";
import { readRelayJson } from "./relay-kv";
import {
  RIVER_LEVEL_KV_KEY,
  RIVER_LEVEL_KV_STALE_MS,
  isRiverLevelRelayPayload,
  type RiverLevelRelayPayload,
} from "./river-level-kv";

const ENDPOINT = "https://api-v3.thaiwater.net/api/v1/thaiwater30/public/waterlevel";

/** The province this board covers. Thai two-digit geocode. */
const PROVINCE_CODE = "50";

/** Direct fallback reads retain their original upstream budget. */
export const RIVER_LEVEL_TTL_MS = 10 * 60_000;
/** Recheck KV within two minutes so fresh relay pushes reach the board promptly. */
export const RIVER_LEVEL_RELAY_TTL_MS = 2 * 60_000;

/** Basin code for the Ping, as published in the feed. */
const PING_BASIN_CODE = 6;

export type RiverSeverity = "good" | "watch" | "alert" | "critical";

export interface RiverGauge {
  /** Stable upstream identifier. */
  id: string;
  /** Upstream's own station code, e.g. "P.1". Null when unpublished. */
  code: string | null;
  /** Thai name as published. Never dropped. */
  nameTh: string;
  /** English name when the source publishes one. */
  nameEn: string | null;
  /** River name in Thai, when the source publishes one. */
  riverTh: string | null;
  /** Basin name in Thai, when the source publishes one. */
  basinTh: string | null;
  latitude: number;
  longitude: number;
  /** Height above mean sea level, metres. The measured value. */
  levelMsl: number;
  /**
   * Metres from this reading to the published bank level. Positive means
   * the water is still below the bank. Derived by the source; we verify
   * the arithmetic rather than trusting it (see tests).
   *
   * NULL when the station publishes no bank level at all. That null is
   * load-bearing, not a gap: it is what stops an ungradable gauge from
   * reading as a safe one in the verdict engine.
   */
  belowBankM: number | null;
  /** Bank level above MSL, metres, as published by the source. */
  bankLevelMsl: number | null;
  /**
   * The source's OWN published critical level above MSL, where it exists.
   * This is the only threshold in the feed that carries an authority,
   * and it exists for exactly one of the province's stations. It is
   * never synthesised.
   */
  criticalLevelMsl: number | null;
  /** Metres of headroom to the published critical level, or null if the
   *  station publishes no threshold. */
  headroomM: number | null;
  /** True when the source flags this station as a key station. */
  keyStation: boolean;
  /** Discharge in m³/s when reported. */
  dischargeM3s: number | null;
  /** Owning agency, English short name as published. */
  agency: string;
  /**
   * OUR reading of severity, from published bank geometry. Explicitly
   * not an upstream class — see the header note on `situation_level`.
   */
  severity: RiverSeverity;
  /**
   * The upstream's numeric situation code, passed through UNCHANGED and
   * not interpreted. Undocumented by the publisher; used as a draw
   * order. Carried so an operator can compare, never so we can claim.
   */
  sourceSituationCode: number | null;
  /** The source's own Thai text for the bank relation, verbatim. */
  sourceBankText: string | null;
  /**
   * Observation time from the feed, as an ISO-8601 instant in UTC.
   * The feed publishes ICT with no offset; this module attaches +07:00
   * and converts, because a timestamp read as UTC would be 7 hours into
   * the future and would render every gauge as impossibly fresh.
   */
  observedAt: string;
}

export interface RiverLevelResponse {
  /** When this module produced the answer. NOT the observation time. */
  generatedAt: string;
  provenance: "live" | "unavailable";
  /** Gauges in the Ping basin that reported a reading. */
  gauges: RiverGauge[];
  /** Count of gauges above, all from this province. */
  gaugeCount: number;
  /** How many of those are on the Ping mainstem itself. */
  pingMainstemCount: number;
  /**
   * Telemetry stations the province's catalogue lists, province-wide —
   * ALL basins, not just the Ping.
   *
   * Read this field carefully, because it is NOT the denominator for
   * `gaugeCount`. The catalogue endpoint carries no basin field at all
   * (checked: `station_id, station_name, station_old_code, lat, long,
   * geocode, province/amphoe/tumbon, agency_id, station_type, hydro_id,
   * qmax`), so there is no way to ask it "how many Ping gauges does this
   * province have". Subtracting 43 from 128 would produce "85 reported
   * nothing", and that sentence is FALSE — most of the 85 are Kok and
   * Chao Phraya stations that were never in scope and were never
   * expected to report here.
   *
   * So the only honest coverage claim is the one the note makes: 43
   * Ping-basin gauges reported. This number exists to let an operator
   * see that the province's telemetry network is much larger than what
   * feeds this board, which is context, not a denominator.
   *
   * Null when the catalogue read failed. Never 0 — that would read as
   * "this province has no telemetry", which is false.
   */
  catalogueCount: number | null;
  /** Set when provenance === "unavailable": why, in plain words. */
  unavailableReason: string | null;
  /** Newest observation in this response, ISO-8601 UTC. */
  observedAt: string | null;
  /** Built from the gauges actually returned. */
  note: string;
  credit: RiverLevelCredit;
  legal: RiverLevelLegal;
}

export interface RiverLevelCredit {
  publisher: string;
  publisherUrl: string;
  agencies: string[];
}

export interface RiverLevelLegal {
  intendedUse: string;
  terms: string;
}

const CREDIT: RiverLevelCredit = {
  publisher: "ThaiWater v3 — National Hydroinformatics Data Center (สทนช.)",
  publisherUrl: "https://www.thaiwater.net",
  agencies: ["RID", "FOP", "HII", "EGAT"],
};

const LEGAL: RiverLevelLegal = {
  intendedUse:
    "Public-goods flood situational awareness for Chiang Mai province. Gauge heights, bank relations and discharge are read to help the province decide river and road risk, and to give the flood panel a measured number instead of a scenario. No personal data is read, derived or published. Nothing here is sold.",
  terms:
    "Observations remain the property of the publishing agencies (Royal Irrigation Department, Department of Water Resources, Hydro-Informatics Institute, Electricity Generating Authority) as credited per gauge. The publisher states no open licence for this feed, and none is claimed here. This integration is keyless, rate-limited to one read per 10 minutes, and limited to Chiang Mai province. Any reuse beyond public-goods situational awareness should be agreed with the publisher and the named agencies first.",
};

// ─── Upstream shape ─────────────────────────────────────────────
// Typed to the shape actually observed, including the parts that are
// inconsistent. Every optional is genuinely optional because every one
// of them was observed missing somewhere in the population.

interface UpstreamBilingual {
  th?: string;
  en?: string;
}

interface UpstreamStation {
  id?: number;
  tele_station_name?: UpstreamBilingual | string | null;
  tele_station_oldcode?: string | null;
  tele_station_lat?: number | null;
  tele_station_long?: number | null;
  min_bank?: number | null;
  ground_level?: number | null;
  offset?: number | null;
  critical_level_m?: number | null;
  critical_level_msl?: number | null;
  is_key_station?: boolean | null;
  qmax?: number | null;
}

/** One raw ThaiWater row, as received. Exported so the plausibility tests
 *  can build fixtures with the same shape the parser actually accepts —
 *  a hand-rolled fixture that drifts from this interface tests nothing. */
export interface UpstreamRow {
  waterlevel_datetime?: string | null;
  /** Height above station zero. Observed null on all 46 rows. */
  waterlevel_m?: string | number | null;
  waterlevel_msl?: string | number | null;
  discharge?: string | number | null;
  situation_level?: number | null;
  diff_wl_bank?: string | number | null;
  diff_wl_bank_text?: string | null;
  agency?: { agency_shortname?: UpstreamBilingual | string | null } | null;
  basin?: { basin_code?: number | null; basin_name?: UpstreamBilingual | null } | null;
  station?: UpstreamStation | null;
  river_name?: string | null;
}

// ─── Coercion ───────────────────────────────────────────────────
// The feed's numbers arrive as strings. A helper that only accepts
// `typeof === "number"` reports a full population as empty; that
// mistake is recorded in the header and guarded by a test.

function num(v: string | number | null | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const t = v.trim();
    if (t === "" || t === "null" || t === "undefined") return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Bilingual fields arrive as `{th,en}`, but not always. */
function bi(v: UpstreamBilingual | string | null | undefined, lang: "th" | "en"): string | null {
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? null : t;
  }
  if (v && typeof v === "object") {
    const t = v[lang];
    if (typeof t === "string" && t.trim() !== "") return t.trim();
    return null;
  }
  return null;
}

/**
 * The feed publishes ICT ("2026-10-02 12:00") with no offset. Read as
 * UTC it would be 7 hours in the future, and every gauge would render
 * as impossibly fresh — a number right / sentence wrong split. So the
 * offset is attached explicitly and the result is a true instant.
 */
const ICT_OFFSET_MINUTES = 7 * 60;

export function parseIctStamp(stamp: string | null | undefined): string | null {
  if (typeof stamp !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(stamp.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const year = +y;
  const month = +mo;
  const day = +d;
  const hour = +h;
  const minute = +mi;
  const second = s ? +s : 0;

  // Range-check the components BEFORE handing them to Date.UTC, which
  // normalises overflow rather than rejecting it: month 13 becomes the
  // next January, and "2026-13-45 99:99" silently becomes a perfectly
  // plausible instant in 2027. A malformed stamp must be rejected, not
  // rounded into a believable observation.
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(asUtc)) return null;

  // Reject calendar-invalid days that survived the range check, e.g.
  // 31 February, by confirming the round trip.
  const round = new Date(asUtc);
  if (round.getUTCFullYear() !== year || round.getUTCMonth() !== month - 1 || round.getUTCDate() !== day) {
    return null;
  }

  return new Date(asUtc - ICT_OFFSET_MINUTES * 60_000).toISOString();
}

// ─── Severity ───────────────────────────────────────────────────
// OUR reading, from the published bank geometry. Not an upstream class.
//
// The bands are ratios of the reading to the bank's height above MSL,
// which is the same shape as the scenario's bank-full ratios so the
// two are comparable, but the geometry is now measured rather than
// assumed. A station with no published bank level cannot be graded
// and is returned as `watch` — never `good`, because an ungradable
// gauge is not evidence of a safe river.

export function severityFor(belowBankM: number | null, headroomM: number | null): RiverSeverity {
  // A published critical level is the strongest statement available.
  // At or above it, the source's own threshold is met.
  if (headroomM !== null && headroomM <= 0) return "critical";

  if (belowBankM === null) return "watch";

  // Still below the bank. How far below decides the rest.
  if (belowBankM <= 0) return "critical"; // at or over the bank
  if (belowBankM <= 1) return "alert"; // within 1 m of overtopping
  if (headroomM !== null && headroomM <= 1) return "alert";
  if (belowBankM <= 3) return "watch";
  return "good";
}

// ─── Projection ─────────────────────────────────────────────────

/**
 * Physical plausibility bounds for a Thai river gauge.
 *
 * projectGauge used to accept ANY finite `waterlevel_msl` as a measurement.
 * A corrupt or mis-scaled value — -9999, 99999, a datum error — then became
 * a river level, fed severityFor, and could move the province's flood verdict.
 * A civic board must not raise an alert on a number that cannot be a river.
 *
 * The bank-relative check is the one that does the real work: each station
 * publishes its own bank level, and no river in Thailand sits 20 m from its
 * own bank. That check is self-calibrating per station and needs no
 * assumption about where in the country the station is.
 *
 * The absolute band is only a garbage filter — deliberately set ABOVE the
 * highest point in Thailand (Doi Inthanon, 2,565 m), because a first pass
 * used 0–1,000 m and was WRONG: live gauge FOP064 reads 1,183.78 m MSL in
 * the Ping headwaters and the band would have deleted a real station. A
 * constant guessed from geography will always lose to geography.
 *
 * These bounds REJECT; they never clamp. Clamping would publish a fabricated
 * river level, which is the one thing this layer must not do. Rejected rows
 * are counted and surfaced (see `skipped` below).
 */
export const PLAUSIBLE_LEVEL_MIN_MSL = 0;
export const PLAUSIBLE_LEVEL_MAX_MSL = 3_000;
/** Ping peaks are a few thousand m³/s; 100,000 is far above any Thai river. */
export const PLAUSIBLE_DISCHARGE_MAX_M3S = 100_000;
/**
 * Metres away from the station's own bank level that a reading may sit.
 * 20 m, not 50: the 2011 Ping flood peaked around 5–6 m over bank, so 20 m
 * is still 3× beyond anything observed in Thailand — while a datum or
 * scaling fault is off by tens of metres. A 50 m tolerance was tried first
 * and rejected: it let a reading 46 m ABOVE its own bank through, which is
 * not a flood, it is a fault.
 */
export const PLAUSIBLE_BANK_DELTA_M = 20;

export function projectGauge(row: UpstreamRow): RiverGauge | null {
  const st = row.station;
  if (!st) return null;

  const levelMsl = num(row.waterlevel_msl);
  if (levelMsl === null) return null; // nothing measured; never invent
  // Reject, never clamp. See PLAUSIBLE_LEVEL_MIN_MSL above: a fabricated
  // river level is worse than a missing one, because a missing one is
  // visible as missing and a fabricated one is not.
  if (levelMsl < PLAUSIBLE_LEVEL_MIN_MSL || levelMsl > PLAUSIBLE_LEVEL_MAX_MSL) return null;

  const dischargeRaw = num(row.discharge);
  if (dischargeRaw !== null && (dischargeRaw < 0 || dischargeRaw > PLAUSIBLE_DISCHARGE_MAX_M3S)) return null;

  const lat = num(st.tele_station_lat);
  const lng = num(st.tele_station_long);
  if (lat === null || lng === null) return null; // cannot place it on a map

  const observedAt = parseIctStamp(row.waterlevel_datetime);
  if (observedAt === null) return null; // an undateable reading cannot be aged

  const bankLevelMsl = num(st.min_bank);
  const criticalLevelMsl = num(st.critical_level_msl);

  // The station's own bank level is the tightest check available, and it
  // needs no history: a reading far from its published bank is a datum or
  // scaling fault, not a flood.
  if (bankLevelMsl !== null && Math.abs(levelMsl - bankLevelMsl) > PLAUSIBLE_BANK_DELTA_M) return null;

  // Prefer the source's own bank delta; fall back to the arithmetic
  // only when it is absent, and never contradict it when present.
  const srcDelta = num(row.diff_wl_bank);
  const belowBankM = srcDelta ?? (bankLevelMsl !== null ? bankLevelMsl - levelMsl : null);

  const headroomM = criticalLevelMsl !== null ? criticalLevelMsl - levelMsl : null;

  return {
    id: String(st.id ?? row.waterlevel_datetime ?? `${lat},${lng}`),
    code: st.tele_station_oldcode ?? null,
    nameTh: bi(st.tele_station_name, "th") ?? bi(st.tele_station_name, "en") ?? "(unnamed)",
    nameEn: bi(st.tele_station_name, "en"),
    riverTh: typeof row.river_name === "string" && row.river_name.trim() !== "" ? row.river_name.trim() : null,
    basinTh: bi(row.basin?.basin_name, "th"),
    latitude: lat,
    longitude: lng,
    levelMsl,
    belowBankM,
    bankLevelMsl,
    criticalLevelMsl,
    headroomM,
    keyStation: st.is_key_station === true,
    dischargeM3s: dischargeRaw,
    agency: bi(row.agency?.agency_shortname, "en") ?? bi(row.agency?.agency_shortname, "th") ?? "unknown",
    severity: severityFor(belowBankM, headroomM),
    sourceSituationCode: typeof row.situation_level === "number" ? row.situation_level : null,
    sourceBankText: typeof row.diff_wl_bank_text === "string" ? row.diff_wl_bank_text : null,
    observedAt,
  };
}

/** Ping mainstem = the source names the river แม่น้ำปิง. */
const PING_RIVER_TH = "แม่น้ำปิง";

export function isPingMainstem(g: RiverGauge): boolean {
  return g.riverTh === PING_RIVER_TH;
}

/** Newest observation across the set, as an ISO instant. */
export function newestObservation(gauges: RiverGauge[]): string | null {
  let best: number | null = null;
  for (const g of gauges) {
    const t = Date.parse(g.observedAt);
    if (Number.isFinite(t) && (best === null || t > best)) best = t;
  }
  return best === null ? null : new Date(best).toISOString();
}

/**
 * The note is built from the gauges actually returned, so it cannot
 * describe a set the operator is not looking at. It never says "safe":
 * the highest reading in the set is named, and the absence of a
 * threshold at a station is stated.
 */
export function riverLevelNote(gauges: RiverGauge[], catalogueCount: number | null, nowMs = Date.now()): string {
  if (gauges.length === 0) {
    return "No gauge in the Ping basin reported a reading at the time of this call. That is an absence of measurement, not a measurement of absence: nothing here says the river is safe.";
  }
  const mainstem = gauges.filter(isPingMainstem);
  const current = gauges.filter(g => isCurrentGaugeReading(g.observedAt, nowMs));
  const withThreshold = current.filter((g) => g.criticalLevelMsl !== null);
  const historicalThreshold = gauges.find(g => g.criticalLevelMsl !== null && !isCurrentGaugeReading(g.observedAt, nowMs));
  const withBank = current.filter(g => typeof g.belowBankM === "number" && Number.isFinite(g.belowBankM));
  const tightest = withBank.reduce<RiverGauge | undefined>((a, b) => (a === undefined || b.belowBankM! < a.belowBankM! ? b : a), undefined);

  const parts: string[] = [];
  parts.push(
    `${gauges.length} gauge${gauges.length === 1 ? "" : "s"} in the Ping basin reported a reading` +
      (mainstem.length ? `, ${mainstem.length} on the Ping mainstem` : "") + ".",
  );

  parts.push(`${current.length} within the last 3 hours; ${gauges.length - current.length} older or timestamp-unverifiable readings are retained as history, not current river conditions.`);
  if (current.length === 0) parts.push("No current gauge observation is available; current river conditions are unverified.");

  if (catalogueCount !== null) {
    // Deliberately NOT "N of 128 reported". The catalogue is province-wide
    // and carries no basin, so that subtraction would silently count
    // out-of-basin stations as "silent". See the field's doc comment.
    parts.push(
      `For context, the province's telemetry catalogue lists ${catalogueCount} stations across all basins; only the Ping-basin ones feed this panel.`,
    );
  }

  if (withThreshold.length > 0) {
    const g = withThreshold[0];
    const headroom = g.headroomM;
    const relation = headroom === null
      ? "its distance from that threshold is unavailable"
      : headroom === 0 ? "at that threshold"
        : `${Math.abs(headroom).toFixed(2)} m ${headroom < 0 ? "above" : "below"} that threshold`;
    parts.push(
      `${g.code ?? g.nameTh} publishes an official critical level of ${g.criticalLevelMsl!.toFixed(2)} m above sea level; it is reading ${g.levelMsl.toFixed(2)} m, ${relation} (observed ${g.observedAt}).`,
    );
  } else if (historicalThreshold) {
    parts.push(`${historicalThreshold.code ?? historicalThreshold.nameTh} publishes an official critical level of ${historicalThreshold.criticalLevelMsl!.toFixed(2)} m above sea level, but its latest available observation (${historicalThreshold.observedAt}) is not current; present conditions at that station are unverified.`);
  } else {
    parts.push("No current station in this response publishes an official critical level.");
  }

  if (tightest) {
    const distance = tightest.belowBankM!;
    const relation = distance === 0 ? "at bank level" : `at ${Math.abs(distance).toFixed(2)} m ${distance < 0 ? "above" : "below"} bank level`;
    parts.push(`Closest to its bank: ${tightest.code ?? tightest.nameTh} ${relation}.`);
  } else if (current.length > 0) {
    parts.push("Current gauges publish no known finite bank relations; their proximity to bank level cannot be compared.");
  }

  parts.push("Severity bands are this board's reading of the published bank geometry, not an upstream warning class.");
  return parts.join(" ");
}

// ─── Fetch ──────────────────────────────────────────────────────

function buildUrl(path: string, params: Record<string, string>): string {
  const u = new URL(`https://api-v3.thaiwater.net/api/v1/thaiwater30${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

async function getJson<T>(url: string, timeoutMs = 8_000): Promise<T | null> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: { accept: "application/json" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    // A failed read is a failed read. It never becomes an empty set.
    return null;
  }
}

/**
 * Like `getJson`, but reports WHY it failed.
 *
 * This exists because a bare null made the two failure modes
 * indistinguishable from the outside: a transport failure and a
 * well-formed response with the wrong shape both produced "ThaiWater
 * returned no data array", which asserts something about the response
 * that a network error does not support. An operator reading that would
 * be told the feed answered, when it never arrived. The distinction is
 * the whole difference between "the source is empty" and "we could not
 * reach the source", and only one of those is a statement about the
 * river.
 */
async function getJsonDetailed<T>(
  url: string,
  timeoutMs = 8_000,
): Promise<{ data: T | null; error: string | null }> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: { accept: "application/json" },
    });
    clearTimeout(timer);
    if (!res.ok) {
      // 429 is not a failure of the river, and the difference matters to
      // whoever is reading. ThaiWater rate-limits per SOURCE IP, and
      // Cloudflare's egress addresses are shared by many tenants, so the
      // board gets throttled while a laptop on a residential connection
      // does not — measured 2026-10-02: eight rapid calls from the
      // building all returned 200 while the Worker returned 429 for the
      // same URL in the same minute. The upstream body is
      // "การใช้งานถึง limit ที่กำหนด" — usage has reached the limit.
      //
      // So the panel says it is a rate limit, not "no data", and the
      // flood axis falls back to blind — which still cannot certify
      // safe. It is a temporary blind, not a quiet river.
      if (res.status === 429) {
        return { data: null, error: "upstream rate limit (HTTP 429) — this is a throttled read, not an empty river" };
      }
      if (res.status === 403) {
        return { data: null, error: "upstream refused the request (HTTP 403)" };
      }
      return { data: null, error: `upstream responded ${res.status}` };
    }
    try {
      return { data: (await res.json()) as T, error: null };
    } catch {
      return { data: null, error: "upstream response was not JSON" };
    }
  } catch (e) {
    const name = e instanceof Error ? e.name : "Error";
    return {
      data: null,
      error: name === "AbortError" ? `upstream timed out after ${timeoutMs} ms` : `upstream unreachable (${name})`,
    };
  }
}

interface WaterlevelEnvelope {
  result?: string;
  data?: UpstreamRow[];
}

/**
 * The province's telemetry station count, for coverage context. A null
 * here means "we could not read the catalogue", which is reported as
 * null and never as 0 — 0 would read as "this province has no
 * telemetry", which is false and is exactly the omission error this
 * board treats as fatal.
 */
async function fetchCatalogueCount(): Promise<number | null> {
  const j = await getJson<{ data?: { tele_waterlevel?: unknown[] } }>(
    buildUrl("/frontend/shared/tele_canal_station", { province_code: PROVINCE_CODE }),
  );
  const arr = j?.data?.tele_waterlevel;
  return Array.isArray(arr) ? arr.length : null;
}

function unavailable(reason: string): RiverLevelResponse {
  return {
    generatedAt: new Date().toISOString(),
    provenance: "unavailable",
    gauges: [],
    gaugeCount: 0,
    pingMainstemCount: 0,
    catalogueCount: null,
    unavailableReason: reason,
    observedAt: null,
    // The note still runs, so a failure reads as a stated absence of
    // measurement rather than a blank panel that could be mistaken for
    // an absence of water.
    note: riverLevelNote([], null) + ` (upstream read failed: ${reason})`,
    credit: CREDIT,
    legal: LEGAL,
  };
}

/**
 * Builds the response from a raw waterlevel envelope — shared by the
 * relay tier and the direct read, so both paths run the same projection,
 * severity bands and note. A live response, or the stated "none usable"
 * absence when no row in the envelope parses to a Ping gauge.
 */
function buildFromEnvelope(
  rows: UpstreamRow[],
  catalogueCount: number | null,
  tier: string,
): RiverLevelResponse {
  // Basin filter: the province also drains to the Kok and the Chao
  // Phraya headwaters, and those are not this board's flood axis.
  const gauges: RiverGauge[] = [];
  let mainstem = 0;
  let skipped = 0;
  for (const r of rows) {
    if (r.basin?.basin_code !== PING_BASIN_CODE) continue;
    const g = projectGauge(r);
    if (!g) {
      skipped++;
      continue;
    }
    gauges.push(g);
    if (isPingMainstem(g)) mainstem++;
  }

  if (gauges.length === 0) {
    // Every row that parsed to nothing is a row the operator is not
    // seeing. It is surfaced rather than dropped silently.
    return unavailable(
      `${tier} returned ${rows.length} rows for province ${PROVINCE_CODE}, none of which were usable Ping gauges` +
        (skipped ? ` (${skipped} failed to parse)` : ""),
    );
  }

  gauges.sort((a, b) => b.latitude - a.latitude);

  return {
    generatedAt: new Date().toISOString(),
    provenance: "live",
    gauges,
    gaugeCount: gauges.length,
    pingMainstemCount: mainstem,
    catalogueCount,
    unavailableReason: null,
    observedAt: newestObservation(gauges),
    note: riverLevelNote(gauges, catalogueCount),
    credit: CREDIT,
    legal: LEGAL,
  };
}

let cache: { at: number; value: RiverLevelResponse; ttlMs: number } | null = null;
let nextRelayCheckAt = 0;

/**
 * Failures are cached too, and for LONGER than successes.
 *
 * This is not an optimisation — it is the mitigation for a constraint
 * measured on 2026-10-02: ThaiWater rate-limits per source IP, and
 * Cloudflare's egress addresses are shared, so the Worker is throttled
 * where a laptop is not. A board that re-polls every 10 minutes into an
 * already-exhausted quota stays blind indefinitely and spends the whole
 * budget being told no.
 *
 * So a failed read is remembered for 30 minutes. During that window the
 * panel keeps showing the same stated reason, and no request goes out.
 * The flood axis is blind while this holds — which is exactly what the
 * blind-axis rules were built for: it may not certify `safe`.
 *
 * Serving the cached failure also means the panel cannot flap between
 * "reporting" and "unavailable" as a single unlucky request lands.
 */
const FAILURE_TTL_MS = 30 * 60_000;

/** Test seam. */
export function resetRiverLevelCache(): void {
  cache = null;
  nextRelayCheckAt = 0;
}

export async function fetchRiverLevel(): Promise<RiverLevelResponse> {
  const now = Date.now();
  const cached = cache && now - cache.at < cache.ttlMs ? cache.value : null;
  if (cached && (cached.provenance === "live" || now < nextRelayCheckAt)) return cached;
  nextRelayCheckAt = now + RIVER_LEVEL_RELAY_TTL_MS;

  // ── Tier 1: the relay's copy ────────────────────────────────────
  // A residential IP reads ThaiWater without the shared-egress throttle
  // (the 429 below), and this tier is what makes the edge work at all.
  // The projection, severity bands and note still run HERE, in the same
  // pure functions the direct path uses — the relay cannot push numbers
  // that bypass the documented bank-geometry methodology.
  const relay = await readRelayJson<RiverLevelRelayPayload>(
    RIVER_LEVEL_KV_KEY,
    RIVER_LEVEL_KV_STALE_MS,
    isRiverLevelRelayPayload,
  );
  if (relay) {
    // envelope.data is unknown[] but the guard validated every entry is
    // an object; projectGauge coerces every field and skips what it
    // cannot use, surfacing the skipped count rather than throwing.
    const value = buildFromEnvelope(
      (relay.envelope.data ?? []) as UpstreamRow[],
      relay.catalogueCount,
      "ThaiWater (the relay's copy)",
    );
    if (value.provenance === "live") {
      cache = { at: now, value, ttlMs: RIVER_LEVEL_RELAY_TTL_MS };
      return value;
    }
    // A fresh copy with nothing usable falls through to the direct
    // read — an empty relay copy is not proof the river is empty.
  }

  // Direct fallback stays in cooldown even if the relay is still unavailable.
  if (cached) return cached;

  // ── Tier 2: the direct read ─────────────────────────────────────
  // Works from a residential IP; from Cloudflare it 429s (shared
  // egress), which is why tier 1 exists.
  const env = await getJsonDetailed<WaterlevelEnvelope>(
    buildUrl("/public/waterlevel", { province_code: PROVINCE_CODE }),
  );

  const rows = env.data?.data;
  if (!Array.isArray(rows)) {
    // Say which failure this is. A network error is not the feed
    // reporting an empty province, and the operator needs to know which
    // one they are looking at.
    const value = unavailable(
      env.error
        ? `could not read the gauge feed: ${env.error}`
        : "ThaiWater answered, but the response carried no data array",
    );
    cache = { at: now, value, ttlMs: FAILURE_TTL_MS };
    return value;
  }

  const value = buildFromEnvelope(rows, await fetchCatalogueCount(), "ThaiWater (direct read)");
  cache = { at: now, value, ttlMs: value.provenance === "live" ? RIVER_LEVEL_TTL_MS : FAILURE_TTL_MS };
  return value;
}

export const RIVER_LEVEL_SOURCES = {
  levels: ENDPOINT,
  catalogue: "https://api-v3.thaiwater.net/api/v1/thaiwater30/frontend/shared/tele_canal_station",
  credit: CREDIT,
  legal: LEGAL,
} as const;
