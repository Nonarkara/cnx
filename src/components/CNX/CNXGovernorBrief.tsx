"use client";

// Governor brief — one screen a governor can read in 30 seconds and forward
// to a LINE group: four hazards in plain Thai with source and age, the
// districts to call (worst air now, with last season's burned area beside
// it), and "copy for LINE" / print. Logic lives in lib/cnx/governor-brief.ts.

import type { RainResponse } from "../../lib/cnx/rain";
import { airActionTh, airActionEn, rainActionTh, rainActionEn, type ProvinceOutlook } from "../../lib/cnx/outlook";
import { useEffect, useMemo, useState } from "react";
import { Copy, Printer, X } from "lucide-react";
import { useModalDialog } from "../../hooks/useModalDialog";
import { fetchJsonOrNull } from "../../lib/client-requests";
import type { ArrivalsResponse } from "../../lib/cnx/arrivals";
import type { BurnSeasonDoc } from "../../lib/cnx/burn-season";
import type { DustboyResponse } from "../../lib/cnx/dustboy";
import { currentFloodHub, type FloodHubResponse } from "../../lib/cnx/floodhub";
import { buildTiles, districtTable, isBriefObservationCurrent, lineText, pm25Band, type BriefLevel, type BriefTile } from "../../lib/cnx/governor-brief";
import { buildExecutiveBrief, leadingAirDistrict, type ExecutiveMetric } from "../../lib/cnx/executive-brief";
import type { FetchResult } from "../../lib/cnx/opensky";
import type { RiverGauge } from "../../lib/cnx/river-level";
import type { CnxTwinResponse } from "../../lib/cnx/twin";
import type { AirQualityResponse, CnxFiresResponse } from "../../types/cnx";
import CnxDisclosure from "./CNXDisclosure";
import { metricUnit } from "./CNXMetricEvidence";
import { DataAge } from "./CNXDataAge";
import { useLang } from "../../hooks/useLang";
import { useOfficialWarnings } from "../../hooks/useOfficialWarnings";
import { officialWatchItems, OFFICIAL_WARNING_MAX_AGE_MS } from "../../lib/cnx/official-watch";

interface Props {
  operationalNotes?: { th: string; en: string }[];
  isOpen: boolean;
  onClose: () => void;
  onOpenMetric?: (id: ExecutiveMetric["id"]) => void;
  air: AirQualityResponse | null;
  dustboy: DustboyResponse | null;
  fires: CnxFiresResponse | null;
  twin: CnxTwinResponse | null;
  riverGauges: RiverGauge[];
  flights: FetchResult | null;
  rain?: RainResponse | null;
  /** 48 h forecast outlook: its first rain and air warnings join the actions. */
  outlook?: ProvinceOutlook | null;
}

const LEVEL_CLS: Record<BriefLevel, string> = {
  good: "border-[var(--sev-good)]",
  watch: "border-[var(--sev-watch)]",
  alert: "border-[var(--sev-alert)]",
  critical: "border-[var(--sev-critical)]",
  unknown: "border-[var(--line)]",
};
const LEVEL_LABEL: Record<BriefLevel, [string, string]> = {
  good: ["ติดตาม", "Monitoring"],
  watch: ["เฝ้าระวัง", "Watch"],
  alert: ["แจ้งเตือน", "Alert"],
  critical: ["วิกฤต", "Critical"],
  unknown: ["ไม่มีข้อมูล", "No data"],
};
// lib/cnx/governor-brief carries Thai-only tile titles and PM2.5 band
// names (the LINE text is Thai); the on-screen English lives here.
const TILE_TITLE_EN: Record<BriefTile["key"], string> = {
  air: "Air quality",
  fire: "Wildfire / hotspots",
  water: "Water",
  visitors: "Aviation · historical",
};
const PM25_BAND_EN: Record<string, string> = {
  "ดีมาก": "Very good",
  "ดี": "Good",
  "ปานกลาง": "Moderate",
  "เริ่มมีผลกระทบต่อสุขภาพ": "Starting to affect health",
  "มีผลกระทบต่อสุขภาพ": "Affecting health",
};

export default function CnxGovernorBrief({ isOpen, onClose, onOpenMetric, air, dustboy, fires, twin, riverGauges, flights, rain = null, outlook = null, operationalNotes = [] }: Props) {
  const dialogRef = useModalDialog(isOpen, onClose);
  const { lang, t } = useLang();
  const officialWarnings = useOfficialWarnings();
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    let closed: HTMLDetailsElement[] = [];
    const expand = () => {
      if (!dialog || closed.length) return;
      closed = [...dialog.querySelectorAll<HTMLDetailsElement>("details[data-print-detail]:not([open])")];
      for (const detail of closed) detail.open = true;
    };
    const restore = () => {
      for (const detail of closed) detail.open = false;
      closed = [];
    };
    window.addEventListener("beforeprint", expand);
    window.addEventListener("afterprint", restore);
    return () => {
      window.removeEventListener("beforeprint", expand);
      window.removeEventListener("afterprint", restore);
    };
  }, [isOpen, dialogRef]);
  const [arrivals, setArrivals] = useState<ArrivalsResponse | null>(null);
  const [floodhub, setFloodhub] = useState<FloodHubResponse | null>(null);
  const [floodStatus, setFloodStatus] = useState<"loading" | "ready" | "error">("loading");
  const [burn, setBurn] = useState<BurnSeasonDoc | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copyState !== "copied") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    void fetchJsonOrNull<ArrivalsResponse>("/api/cnx/arrivals", opts).then((d) => d && setArrivals(d));
    setFloodhub(null);
    setFloodStatus("loading");
    void fetchJsonOrNull<FloodHubResponse>("/api/cnx/floodhub", opts).then((d) => {
      if (controller.signal.aborted) return;
      setFloodhub(d);
      setFloodStatus(d ? "ready" : "error");
    });
    void fetchJsonOrNull<BurnSeasonDoc>("/data/cnx/burn-season.json", opts).then((d) => d && setBurn(d));
    return () => controller.abort();
  }, [isOpen]);

  const brief = useMemo(() => {
    const now = new Date(isOpen ? Math.max(clock, Date.now()) : clock);
    const executive = buildExecutiveBrief({ air, dustboy, fires, twin, riverGauges, flights, rain, now });
    const historicalDistricts = districtTable(dustboy?.provenance === "live" ? dustboy.stations : [], burn, now);
    const districts = historicalDistricts.length ? historicalDistricts : executive.districts.map((d) => ({ ...d, burnedLastSeasonRai: null, forestShare: null }));
    const freshDust = dustboy?.provenance === "live" ? dustboy.stations.filter((s) => s.province === "เชียงใหม่" && s.pm25 !== null && !s.suspect && isBriefObservationCurrent(s.observedAt, now)) : [];
    const pcd = (air?.stations ?? []).filter((s) => s.source === "pcd" && typeof s.pm25 === "number" && isBriefObservationCurrent(s.observedAt, now));
    const airMetric = executive.metrics.find((m) => m.id === "air")!;
    const airGround = { avg: airMetric.state === "current" ? Number(airMetric.value) : null, stations: pcd.length || freshDust.length, observedAt: airMetric.observedAt, source: airMetric.source };
    const water = executive.metrics.find((m) => m.id === "water")!;
    const river = water.state === "current" ? { th: water.summaryTh, en: water.summaryEn, level: water.level, observedAt: water.observedAt, source: water.source, kind: water.source === "ThaiWater rain gauges" ? "rain" as const : "river" as const } : null;
    const latestDetection = executive.metrics.find(m => m.id === "fire")!.observedAt;
    const yesterday = arrivals?.days[1];
    const tiles = buildTiles({
      now,
      airGround,
      worstDistrict: executive.districts[0] ? { ...executive.districts[0], burnedLastSeasonRai: null, forestShare: null } : null,
      fires: {
        live: fires?.provenance === "live" && isBriefObservationCurrent(fires.generatedAt, now),
        count: fires?.provenance === "live" ? (fires.provinceCount ?? fires.totalCount) : null,
        observedAt: latestDetection,
        source: fires?.liveSource === "open-24h" ? "NASA VIIRS (open 24 h)" : "NASA FIRMS",
      },
      river,
      floodForecast: floodhub,
      arrivals: yesterday
        ? { date: yesterday.date, flights: yesterday.totalFlights, international: yesterday.internationalFlights, estimatedVisitors: yesterday.estimatedVisitors }
        : null,
    });
    const url = "https://cnx.nonarkara.org/cnx";
    const district = leadingAirDistrict(executive);
    const city = executive.cityRiver;
    const cityTh = city.state === "stale" ? "ยังประเมินระดับน้ำในตัวเมืองไม่ได้ · ข้อมูลสถานี P.1 เก่า" : "ยังประเมินระดับน้ำในตัวเมืองไม่ได้ · สถานี P.1 ไม่มีค่าปัจจุบัน";
    const cityEn = city.state === "stale" ? "City river level unverified · P.1 is stale" : "City river level unverified · No current P.1 reading";
    const waterTile = tiles.find(tile => tile.key === "water")!;
    if (city.state !== "current") {
      if (waterTile.level === "good") waterTile.level = "unknown";
      waterTile.th = `${cityTh} · ${waterTile.th}`;
      waterTile.en = `${cityEn} · ${waterTile.en}`;
    }
    const checks = executive.metrics.filter((m) => m.level !== "good" || (m.id === "water" && city.state !== "current"));
    const concerns = checks.map((metric) => ({ id: metric.id, th: metric.id === "water" && city.state !== "current" ? "ติดต่อชลประทานเพื่อยืนยันค่าที่สถานี P.1" : metric.actionTh, en: metric.id === "water" && city.state !== "current" ? "Confirm P.1 with irrigation staff" : metric.actionEn }));
    const forecastChecks = [
      ...(outlook?.rain[0] ? [{ id: "forecast-rain", th: `48 ชม. ฝน (แบบจำลอง): ${rainActionTh(outlook.rain[0])}`, en: `48 h rain (model): ${rainActionEn(outlook.rain[0])}` }] : []),
      ...(outlook?.air[0] ? [{ id: "forecast-air", th: `48 ชม. ฝุ่น (แบบจำลอง): ${airActionTh(outlook.air[0])}`, en: `48 h air (model): ${airActionEn(outlook.air[0])}` }] : []),
    ];
    const actions = [...concerns, ...forecastChecks];
    const official = officialWatchItems(officialWarnings, now);
    const officialText = official.map(item => [item.valueTh, item.evidenceTh, item.actionTh,
      `${item.source}${item.observedAt ? ` · ตรวจเมื่อ ${new Date(item.observedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}` : " · ยังยืนยันเวลาตรวจไม่ได้"}`,
      item.evidenceUrl,
    ].filter(Boolean).join("\n")).join("\n");
    const [heading, ...body] = lineText(tiles, districts, now, url, actions.map(action => action.th)).split("\n");
    return { now, tiles, districts, actions, official, district, city, cityTh, cityEn, executive, forecastChecks, currentFloodForecast: currentFloodHub(floodhub, now), text: [heading, "ประกาศทางการ · กรมอุตุนิยมวิทยา", officialText, ...body, ...(operationalNotes.length ? ["หลักฐานปฏิบัติการเพิ่มเติม:", ...operationalNotes.map(note => `• ${note.th}`)] : [])].join("\n") };
  }, [air, dustboy, fires, twin, riverGauges, flights, rain, outlook, arrivals, floodhub, burn, clock, isOpen, operationalNotes, officialWarnings]);

  if (!isOpen) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(brief.text);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <div data-governor-brief="true" className="fixed inset-0 z-[200] flex items-start justify-center overflow-y-auto bg-black/60 p-2 sm:p-4 print:static print:bg-white print:p-0" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("สรุปสถานการณ์สำหรับผู้ว่าฯ", "Governor brief")}
        lang={lang}
        className="relative my-2 w-full max-w-[760px] border border-[var(--line)] bg-[var(--bg)] p-4 sm:my-4 sm:p-5 print:my-0 print:max-w-none print:border-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 md:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div className="min-w-0">
            <h2 className="text-[22px] font-semibold leading-snug text-[var(--ink)] sm:text-[26px]">{t("เชียงใหม่ · สรุปสถานการณ์", "Chiang Mai situation brief")}</h2>
            <p className="mt-1 text-[12px] text-[var(--dim)]">{brief.now.toLocaleString(lang === "en" ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", dateStyle: "long", timeStyle: "short" })}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("ปิดสรุปผู้ว่าฯ", "Close governor brief")} className="col-start-2 row-start-1 flex min-h-11 min-w-11 items-center justify-center border border-[var(--line)] print:hidden md:col-start-3">
            <X className="h-4 w-4" />
          </button>
          <div className="col-span-2 flex flex-wrap items-center gap-2 print:hidden md:col-span-1 md:col-start-2 md:row-start-1">
          <button type="button" onClick={copy} className="cnx-primary-action flex min-h-11 items-center gap-2 border px-3 text-[13px] font-semibold">
            <Copy className="h-3.5 w-3.5" />{copyState === "copied" ? t("คัดลอกแล้ว", "Copied") : t("คัดลอกส่ง LINE", "Copy Thai text for LINE")}
          </button>
          <button type="button" onClick={() => window.print()} className="flex min-h-11 items-center gap-1.5 border border-[var(--line)] px-3 text-[12px]">
            <Printer className="h-3.5 w-3.5" />{t("พิมพ์", "Print")}
          </button>
          </div>
        </div>
        {copyState !== "idle" && <p role="status" className="mt-2 text-[12px] text-[var(--dim)] print:hidden">{copyState === "failed" ? t("คัดลอกไม่สำเร็จ เปิดข้อความด้านล่างแล้วเลือกคัดลอกด้วยตนเอง", "Copy failed; open the text below and copy manually.") : t("คัดลอกพร้อมแหล่งที่มาและเวลาแล้ว", "Copied with sources and reference times.")}</p>}
        <section aria-label={t("ประกาศทางการ", "Official warnings")} className="mt-3 border-t border-[var(--line)]">
          {brief.official.map(item => {
            const urgent = item.level !== "good" && item.level !== "unknown";
            const source = item.observedAt ? <DataAge observedAt={item.observedAt} source={item.source} staleAfterMs={OFFICIAL_WARNING_MAX_AGE_MS} className="!tracking-normal" /> : item.source;
            return urgent ? (
              <article key={item.id} className={`border-b border-l-2 py-2 pl-2 ${LEVEL_CLS[item.level]}`}>
                <p className="text-sm font-semibold">{t(item.valueTh, item.valueEn)}</p>
                <p className="mt-1 max-w-[65ch] text-sm">{t(item.actionTh ?? "", item.actionEn ?? "")}</p>
                <p className="mt-1 max-w-[65ch] text-xs text-[var(--dim)]">{t(item.evidenceTh, item.evidenceEn)}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-[var(--dim)]">
                  {source}
                  {item.evidenceUrl && <a href={item.evidenceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-[var(--cool)] underline">{t("อ่านประกาศทางการ", "Read official warning")} ↗</a>}
                </div>
              </article>
            ) : (
              <CnxDisclosure key={item.id} print headline={<>
                <strong className="block">{t(item.valueTh, item.valueEn)}</strong>
                <span className="block text-xs text-[var(--dim)]">{source} · {item.level === "good" ? t("ยังต้องติดตามค่าที่วัด", "Continue checking measurements") : t("ตรวจประกาศจากกรมอุตุนิยมวิทยา", "Check with TMD")}</span>
              </>}>
                <p className="max-w-[65ch] text-xs text-[var(--dim)]">{t(item.evidenceTh, item.evidenceEn)}</p>
              </CnxDisclosure>
            );
          })}
        </section>
        <section aria-label={t("หลักฐานปัจจุบัน", "Current evidence")}>
          {brief.tiles.filter(tile => tile.key !== "visitors").sort((a, b) => {
            const rank: Record<BriefLevel, number> = { critical: 0, alert: 1, unknown: 2, watch: 3, good: 4 };
            return rank[a.level] - rank[b.level];
          }).map(tile => {
            const metric = brief.executive.metrics.find(item => item.id === tile.key)!;
            const district = tile.key === "air" ? brief.district : undefined;
            const cityGap = tile.key === "water" && brief.city.state !== "current";
            const asOf = district ? district.observedAt : tile.observedAt;
            const source = district ? "CMU DustBoy ground sensors" : tile.key === "water" ? metric.source : tile.source;
            const ageHours = tile.key === "fire" ? 24 : tile.key === "water" && metric.source === "ThaiWater rain gauges" ? 6 : 3;
            const action = brief.actions.find(item => item.id === tile.key);
            const headline = district
              ? t(`อ.${district.th} · PM2.5 ${district.pm25} µg/m³ · คัดกรองเบื้องต้น`, `${district.en} · PM2.5 ${district.pm25} µg/m³ · screening`)
              : tile.key === "water"
                ? metric.state === "current"
                  ? `${t(metric.locationTh ?? "", metric.locationEn ?? "")} · ${metric.value} ${metricUnit(metric.unit, lang)}`
                  : t(metric.summaryTh, metric.summaryEn)
                : tile.key === "air" && metric.state === "current"
                  ? t(`PM2.5 เฉลี่ยจากสถานี ${metric.value} µg/m³ · คัดกรองเบื้องต้น`, `Station mean PM2.5 ${metric.value} µg/m³ · screening`)
                  : t(tile.th, tile.en);
            const forecast = brief.currentFloodForecast;
            return (
              <CnxDisclosure key={tile.key} print className={`border-l-2 pl-2 ${LEVEL_CLS[tile.level]}`} headline={<>
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <strong>{t(tile.titleTh, TILE_TITLE_EN[tile.key])}</strong>
                  {tile.level !== "good" && (!cityGap || tile.level !== "unknown") && <span className="text-xs text-[var(--dim)]">{t(...LEVEL_LABEL[tile.level])}</span>}
                </span>
                {cityGap && <span className="block font-semibold">{t(brief.cityTh, brief.cityEn)}</span>}
                {(!cityGap || metric.state === "current") && <span className="block">{headline}</span>}
                <span className="block text-xs text-[var(--dim)]">
                  {asOf ? <DataAge observedAt={asOf} source={source} staleAfterMs={ageHours * 3600_000} className="!tracking-normal" /> : source}
                </span>
                {tile.key === "water" && forecast?.outlook === "flooding" && <span className="block font-semibold">{t("Google Flood Hub คาดระดับน้ำสูงกว่าปกติ · แบบจำลอง", "Google Flood Hub projects above-normal river water · model")}</span>}
                {action && <span className="block text-xs">{t(action.th, action.en)}</span>}
                {cityGap && ["alert", "critical"].includes(metric.level) && <span className="block text-xs">{t(metric.actionTh, metric.actionEn)}</span>}
              </>}>
                <p className="max-w-[65ch] text-sm">{t(tile.th, tile.en)}</p>
                {district && tile.observedAt && <DataAge observedAt={tile.observedAt} source={tile.source} staleAfterMs={3 * 3600_000} />}
                {cityGap && brief.city.observedAt && <DataAge observedAt={brief.city.observedAt} source="ThaiWater · P.1" staleAfterMs={3 * 3600_000} />}
                {tile.key === "water" && floodStatus !== "loading" && !brief.currentFloodForecast && <p className="mt-1 text-xs text-[var(--dim)]">
                  {floodStatus === "error"
                    ? t("Google Flood Hub อ่านไม่ได้ในรอบนี้ ให้ดูระดับน้ำและประกาศทางการ", "Google Flood Hub is unavailable this check. Use measured river levels and official notices.")
                    : t("ไม่มีพยากรณ์ Google Flood Hub ที่ยังใช้ได้ในขณะนี้", "No current Google Flood Hub forecast is available.")}
                </p>}
                {onOpenMetric && <button type="button" onClick={() => { onClose(); onOpenMetric(metric.id); }} className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--cool)] underline print:hidden">
                  {t("ตรวจหลักฐาน", "Inspect evidence")}<span className="sr-only"> · {t(tile.titleTh, TILE_TITLE_EN[tile.key])}</span>
                </button>}
              </CnxDisclosure>
            );
          })}
        </section>
        {brief.forecastChecks.length > 0 && <CnxDisclosure print headline={<>
          <strong className="block">{t("พยากรณ์ 48 ชม. · แบบจำลอง", "48 h model outlook")}</strong>
          {outlook?.rain[0] && <span className="block">{t(
            `ฝนหนัก · อ.${outlook.rain[0].district.nameTh}`,
            `Heavy rain · ${outlook.rain[0].district.nameEn}`,
          )}</span>}
          {outlook?.air[0] && <span className="block">{t(
            `PM2.5 สูง · อ.${outlook.air[0].district.nameTh}`,
            `Elevated PM2.5 · ${outlook.air[0].district.nameEn}`,
          )}</span>}
        </>}>
          <ol className="space-y-1 text-sm">{brief.forecastChecks.map(action => <li key={action.id}>{t(action.th, action.en)}</li>)}</ol>
        </CnxDisclosure>}


        <CnxDisclosure print headline={t("อำเภอที่มีหลักฐานสำหรับติดตาม", "Districts with evidence to follow")}>
          <p className="max-w-[65ch] text-[11px] text-[var(--dim)]">
            {t(
              "PM2.5 คือค่าเฉลี่ยสถานี DustBoy ที่ใช้ได้ในอำเภอ ไม่ครอบคลุมทุกพื้นที่ ส่วนพื้นที่เผาปีก่อนมาจาก HII Tamroypao และอาจนับพื้นที่เดิมซ้ำเมื่อเผาหลายครั้ง ไม่ใช่เหตุการณ์วันนี้",
              "PM2.5 is the average of usable DustBoy stations in the district and does not cover every area. Last season's burned area comes from HII Tamroypao and may count the same land twice when it burned more than once; it is not today's event.",
            )}
          </p>
          <div className="overflow-x-auto">
          <table className="mt-2 w-full border-collapse text-[12px] tabular-nums">
            <thead>
              <tr className="text-left font-mono text-[11px] uppercase tracking-[0.1em] text-[var(--dim)]">
                <th className="py-1 font-normal">{t("อำเภอ", "District")}</th>
                <th className="py-1 text-right font-normal">PM2.5 (µg/m³)</th>
                <th className="py-1 text-right font-normal">{t("สถานี", "Stations")}</th>
                <th className="py-1 text-right font-normal">{t("พื้นที่เผาย้อนหลัง (ไร่)", "Burned last season (rai)")}</th>
                <th className="py-1 text-right font-normal">{t("สัดส่วนป่า", "Forest share")}</th>
              </tr>
            </thead>
            <tbody>
              {brief.districts.length === 0 && <tr><td colSpan={5} className="py-5 text-sm text-[var(--dim)]">{t("ยังไม่มีข้อมูลรายอำเภอที่ผ่านเงื่อนไข", "No qualifying district evidence yet.")}</td></tr>}
              {brief.districts.slice(0, 10).map((d) => (
                <tr key={d.th} className="border-t border-[var(--line)]">
                  <td className="py-1">
                    {t(d.th, d.en)}
                    {d.observedAt && <span className="mt-1 block text-[11px] text-[var(--dim)]">{new Date(d.observedAt).toLocaleString(lang === "en" ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" })}</span>}
                  </td>
                  <td className="py-1 text-right">{d.pm25 === null ? "—" : <span title={t(pm25Band(d.pm25).th, PM25_BAND_EN[pm25Band(d.pm25).th])}>{d.pm25}</span>}</td>
                  <td className="py-1 text-right text-[var(--dim)]">{d.sensors || "—"}</td>
                  <td className="py-1 text-right">{d.burnedLastSeasonRai?.toLocaleString("en-US") ?? "—"}</td>
                  <td className="py-1 text-right text-[var(--dim)]">{d.forestShare === null ? "—" : `${d.forestShare}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </CnxDisclosure>

        {operationalNotes.length > 0 && <CnxDisclosure print headline={t("หลักฐานปฏิบัติการเพิ่มเติม", "Additional operational evidence")}>
          <ul className="mt-3 grid items-start gap-x-6 gap-y-3 md:grid-cols-2">{operationalNotes.map((note, index) => <li key={index} className="min-w-0 max-w-[65ch] break-words text-sm leading-relaxed">{t(note.th, note.en)}</li>)}</ul>
        </CnxDisclosure>}
        <CnxDisclosure print headline={t("การบิน · ข้อมูลย้อนหลัง", "Aviation · historical coverage")}>
          {brief.tiles.filter(tile => tile.key === "visitors").map(tile => <div key={tile.key} className="mt-1 max-w-[65ch] text-sm leading-relaxed">
            <p>{t(tile.th, tile.en)}</p>
            <p className="mt-1 text-[12px] text-[var(--dim)]">{tile.source} · {t("เฉพาะเที่ยวบินที่เครือข่ายตรวจพบ อาจไม่ครบทั้งสนามบิน", "Receiver observations may not cover every airport arrival")}</p>
            {onOpenMetric && <button type="button" onClick={() => { onClose(); onOpenMetric("mobility"); }} className="mt-1 inline-flex min-h-11 items-center text-[12px] text-[var(--cool)] underline print:hidden">{t("ตรวจหลักฐาน", "Inspect evidence")}<span className="sr-only"> · {t("การบิน · ข้อมูลย้อนหลัง", "Aviation · historical")}</span></button>}
          </div>)}
        </CnxDisclosure>
        <CnxDisclosure className="print:hidden" headline={t("ข้อความที่จะคัดลอก (LINE)", "Text that will be copied (LINE, in Thai)")}>
          <pre lang="th" className="mt-2 whitespace-pre-wrap border border-[var(--line)] bg-[var(--bg-surface)] p-3 font-sans text-[12px] text-[var(--ink)]">
            {brief.text}
          </pre>
        </CnxDisclosure>
      </div>
    </div>
  );
}
