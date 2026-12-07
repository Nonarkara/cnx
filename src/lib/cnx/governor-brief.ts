// Governor brief — the province in four lines, the districts to call, and a
// Thai summary ready to paste into LINE. Pure: it only reshapes feeds the
// board already has, so every number keeps its source and age, and a feed
// that is missing says "no data" instead of reading as calm.

import { currentFloodHub, type FloodHubResponse } from "./floodhub";
import type { BurnSeasonDoc } from "./burn-season";
import type { DustboyStation } from "./dustboy";

export type BriefLevel = "good" | "watch" | "alert" | "critical" | "unknown";

export interface BriefTile {
  key: "air" | "fire" | "water" | "visitors";
  titleTh: string;
  level: BriefLevel;
  /** One plain-Thai line, then an English gloss. */
  th: string;
  en: string;
  source: string;
  observedAt: string | null;
}

export interface BriefDistrict {
  th: string;
  en: string;
  pm25: number | null;
  sensors: number;
  burnedLastSeasonRai: number | null;
  forestShare: number | null;
  observedAt: string | null;
}

export function isBriefObservationCurrent(observedAt: string | null, now = new Date(), maxAgeHours = 3): boolean {
  const age = now.getTime() - Date.parse(observedAt ?? "");
  return Number.isFinite(age) && age >= -5 * 60_000 && age <= maxAgeHours * 3_600_000;
}

/** Thai PCD PM2.5 bands (24-h, µg/m³): 0–15 very good, –25 good,
 *  –37.5 moderate, –75 starts to affect health, >75 affects health. */
export function pm25Band(v: number): { level: BriefLevel; th: string } {
  if (v <= 15) return { level: "good", th: "ดีมาก" };
  if (v <= 25) return { level: "good", th: "ดี" };
  if (v <= 37.5) return { level: "watch", th: "ปานกลาง" };
  if (v <= 75) return { level: "alert", th: "เริ่มมีผลกระทบต่อสุขภาพ" };
  return { level: "critical", th: "มีผลกระทบต่อสุขภาพ" };
}

/** DustBoy station names carry the district loosely ("เมือง", a doubled
 *  tone mark in "พร้้าว"); map them onto HII's 25 official names. */
export function canonicalDistrict(raw: string, official: string[]): string | null {
  const clean = (s: string) => s.normalize("NFC").replace(/([่-๋])\1+/g, "$1").replace(/\s+/g, "");
  const r = clean(raw);
  if (!r) return null;
  if (r === "เมือง" || r === "อ.เมือง") return official.find((o) => o === "เมืองเชียงใหม่") ?? null;
  return official.find((o) => clean(o) === r) ?? null;
}

export function districtTable(stations: DustboyStation[], burn: BurnSeasonDoc | null, now = new Date()): BriefDistrict[] {
  const official = burn?.districtsLatest ?? [];
  const names = official.map((d) => d.th);
  const readings = new Map<string, DustboyStation[]>();
  for (const s of stations) {
    if (s.province !== "เชียงใหม่" || s.pm25 === null || !Number.isFinite(s.pm25) || s.suspect || !isBriefObservationCurrent(s.observedAt, now)) continue;
    const d = canonicalDistrict(s.district, names);
    if (d) readings.set(d, [...(readings.get(d) ?? []), s]);
  }
  const rows: BriefDistrict[] = official.map((d) => {
    const r = readings.get(d.th) ?? [];
    return {
      th: d.th,
      en: d.en,
      pm25: r.length ? Math.round((r.reduce((a, b) => a + (b.pm25 ?? 0), 0) / r.length) * 10) / 10 : null,
      sensors: r.length,
      burnedLastSeasonRai: d.totalRai,
      forestShare: d.totalRai > 0 ? Math.round((d.forestRai / d.totalRai) * 100) : null,
      observedAt: r.length ? r.map((s) => s.observedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0] : null,
    };
  });
  // Worst air first; districts without a sensor sink, ordered by burn history.
  return rows.sort((a, b) => (b.pm25 ?? -1) - (a.pm25 ?? -1) || (b.burnedLastSeasonRai ?? 0) - (a.burnedLastSeasonRai ?? 0));
}

export interface BriefInputs {
  now: Date;
  airGround: { avg: number | null; stations: number; observedAt: string | null; source: string };
  worstDistrict: BriefDistrict | null;
  fires: { live: boolean; count: number | null; observedAt: string | null; source: string };
  river: { th: string; en: string; level: BriefLevel; observedAt: string | null; source?: string; kind?: "rain" | "river" } | null;
  floodForecast: FloodHubResponse | null;
  arrivals: { date: string; flights: number; international: number; estimatedVisitors: number } | null;
}

export function buildTiles(i: BriefInputs): BriefTile[] {
  const air: BriefTile =
    i.airGround.avg === null || !isBriefObservationCurrent(i.airGround.observedAt, i.now)
      ? { key: "air", titleTh: "คุณภาพอากาศ", level: "unknown", th: "ไม่มีข้อมูลเซนเซอร์ภาคพื้นดินที่เป็นปัจจุบัน", en: "No current ground-sensor reading", source: i.airGround.source, observedAt: i.airGround.observedAt }
      : (() => {
          const district = i.worstDistrict;
          const worst = district?.pm25 != null && isBriefObservationCurrent(district.observedAt, i.now) ? district : null;
          const when = worst ? new Date(worst.observedAt!).toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" }) : null;
          const worstTh = worst ? ` · สูงสุด อ.${worst.th} ${worst.pm25} มคก./ลบ.ม. (DustBoy ${when} น.)` : "";
          const worstEn = worst ? `; highest measured district ${worst.en} ${worst.pm25} µg/m³ (DustBoy ${when} Bangkok)` : "";
          return {
            key: "air",
            titleTh: "คุณภาพอากาศ",
            level: pm25Band(Math.max(i.airGround.avg, worst?.pm25 ?? 0)).level,
            th: `PM2.5 เฉลี่ย ${i.airGround.avg} มคก./ลบ.ม.${worstTh} · คัดกรองเบื้องต้น ไม่ใช่การประเมินสุขภาพจากค่าเฉลี่ย 24 ชม.`,
            en: `Ground PM2.5 average ${i.airGround.avg} µg/m³ across ${i.airGround.stations} sensors${worstEn}; screening bands, not a verified 24-hour average`,
            source: i.airGround.source,
            observedAt: i.airGround.observedAt,
          };
        })();

  const fire: BriefTile = !i.fires.live || i.fires.count === null
    ? { key: "fire", titleTh: "ไฟป่า/จุดความร้อน", level: "unknown", th: "ไม่มีข้อมูลดาวเทียมรอบล่าสุด", en: "No live satellite pass", source: i.fires.source, observedAt: null }
    : {
        key: "fire",
        titleTh: "ไฟป่า/จุดความร้อน",
        level: (i.fires.count ?? 0) > 30 ? "alert" : (i.fires.count ?? 0) > 0 ? "watch" : "good",
        th: (i.fires.count ?? 0) === 0 ? "ไม่พบจุดความร้อนในเขตจังหวัดใน 24 ชม. (เมฆอาจบังได้)" : `พบจุดความร้อนในเขตจังหวัด ${i.fires.count} จุดใน 24 ชม.`,
        en: `${i.fires.count ?? 0} VIIRS hotspots inside Chiang Mai province in 24 h (cloud can hide fires)`,
        source: i.fires.source,
        observedAt: i.fires.observedAt,
      };

  const flood = currentFloodHub(i.floodForecast, i.now);
  const currentPoints = flood?.points.filter(p => p.severity !== "UNKNOWN") ?? [];
  const coverage = flood ? `${currentPoints.length}/${flood.points.length}` : "0";
  const forecastTh = flood?.outlook === "flooding"
    ? "Google คาดการณ์ระดับน้ำสูงกว่าปกติในแม่น้ำ ไม่ใช่การวัดจริง"
    : flood?.outlook === "none-forecast"
      ? "Google ไม่คาดการณ์น้ำท่วมแม่น้ำ (ไม่ใช่การยืนยันว่าปลอดภัย)"
      : flood ? "พยากรณ์แม่น้ำ Google มีข้อมูลไม่ครบ" : "ไม่มีพยากรณ์แม่น้ำ Google ที่เป็นปัจจุบัน";
  const forecastEn = flood?.outlook === "flooding"
    ? "Google forecasts above-normal river water; model, not a measurement"
    : flood?.outlook === "none-forecast"
      ? "Google forecasts no river flooding (not an all-clear)"
      : flood ? "Incomplete Google river-forecast coverage" : "No current Google river forecast";
  const coverageTh = ` · ${forecastTh}${flood ? ` · ใช้ได้ ${coverage} จุด` : ""} · ไม่ครอบคลุมน้ำท่วมขังในเมืองหรือน้ำป่าไหลหลาก`;
  const coverageEn = `; ${forecastEn}${flood ? `; ${coverage} points current` : ""}; does not cover urban or flash flooding`;
  const water: BriefTile = i.river && isBriefObservationCurrent(i.river.observedAt, i.now, i.river.kind === "rain" ? 6 : 3)
    ? {
        key: "water",
        titleTh: "น้ำ",
        level: flood?.outlook === "flooding" && i.river.level === "good" ? "watch" : i.river.level,
        th: `${i.river.th}${coverageTh}`,
        en: `${i.river.en}${coverageEn}`,
        source: `${i.river.source ?? "ThaiWater"}${flood ? " · Google Flood Hub" : ""}`,
        observedAt: i.river.observedAt,
      }
    : { key: "water", titleTh: "น้ำ", level: "unknown", th: `ไม่มีข้อมูลระดับน้ำที่วัดได้จริง${coverageTh}`, en: `No current measured river level${coverageEn}`, source: flood ? "ThaiWater · Google Flood Hub" : "ThaiWater", observedAt: null };

  const visitors: BriefTile = i.arrivals
    ? {
        key: "visitors",
        titleTh: "การบิน · ข้อมูลย้อนหลัง",
        level: "good",
        th: `ตรวจพบเที่ยวบินเข้าเชียงใหม่ ${i.arrivals.flights} เที่ยว (ต่างประเทศ ${i.arrivals.international}) — ${thaiDate(i.arrivals.date)} · ประมาณผู้โดยสาร ${i.arrivals.estimatedVisitors.toLocaleString("en-US")} คนจากจำนวนที่นั่งและอัตราบรรทุกสมมติ ไม่ใช่ยอดผู้โดยสารจริงหรือจำนวนนักท่องเที่ยว`,
        en: `${i.arrivals.flights} arrivals (${i.arrivals.international} international) on ${i.arrivals.date}; ~${i.arrivals.estimatedVisitors} passengers (estimate: seats × assumed load factor, not measured passengers or tourists)`,
        source: "OpenSky arrivals at VTCC",
        observedAt: null,
      }
    : { key: "visitors", titleTh: "การบิน · ข้อมูลย้อนหลัง", level: "unknown", th: "ไม่มีข้อมูลเที่ยวบินขาเข้า", en: "No arrivals data", source: "OpenSky", observedAt: null };

  return [air, fire, water, visitors];
}

const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** 2026-10-03 → "3 ต.ค. 2569". */
export function thaiDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return `${d} ${TH_MONTHS[m - 1]} ${y + 543}`;
}

const MARK: Record<BriefLevel, string> = { good: "🟢", watch: "🟡", alert: "🟠", critical: "🔴", unknown: "⚪" };

/** Plain text for a LINE group: dated, one line per hazard, top districts,
 *  sources, and the link. No markdown — LINE shows it literally. */
export function lineText(tiles: BriefTile[], districts: BriefDistrict[], now: Date, url: string, actions: string[] = []): string {
  const bkk = new Date(now.getTime() + 7 * 3_600_000);
  const time = `${String(bkk.getUTCHours()).padStart(2, "0")}:${String(bkk.getUTCMinutes()).padStart(2, "0")} น.`;
  const worst = districts.filter((d) => d.pm25 !== null).slice(0, 3);
  return [
    `สรุปสถานการณ์จังหวัดเชียงใหม่ ${thaiDate(bkk.toISOString())} เวลา ${time}`,
    ...tiles.map((t) => `${MARK[t.level]} ${t.titleTh}: ${t.th}${Number.isFinite(Date.parse(t.observedAt ?? "")) ? `\n  เวลาอ้างอิง: ${new Date(t.observedAt!).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" })}` : "\n  เวลาอ้างอิง: ไม่ทราบ"}`),
    ...(worst.length ? [`อำเภอที่ค่าฝุ่นสูงสุด: ${worst.map((d) => `${d.th} ${d.pm25}`).join(" · ")}`] : []),
    ...(actions.length ? ["ตรวจสอบต่อ:", ...actions.map((action) => `• ${action}`)] : []),
    `ที่มา: ${[...new Set(tiles.map((t) => t.source))].join(" · ")}`,
    `ดูต่อ: ${url}`,
  ].join("\n");
}
