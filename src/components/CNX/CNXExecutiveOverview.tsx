"use client";

import type { RainResponse } from "../../lib/cnx/rain";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, FileText, Flame, Map, Phone, Plane, Radio, Waves, Wind, type LucideIcon } from "lucide-react";
import type { AirQualityResponse, CnxFiresResponse, SocialListeningResponse } from "../../types/cnx";
import type { DustboyResponse } from "../../lib/cnx/dustboy";
import type { CnxTwinResponse } from "../../lib/cnx/twin";
import type { RiverGauge } from "../../lib/cnx/river-level";
import type { FetchResult } from "../../lib/cnx/opensky";
import { buildExecutiveBrief, leadingAirDistrict, priorityMetrics, type ExecutiveDistrict, type ExecutiveMetric } from "../../lib/cnx/executive-brief";
import { useLang } from "../../hooks/useLang";
import type { Lang } from "../../lib/i18n";
import CnxDisclosure from "./CNXDisclosure";
import { metricUnit } from "./CNXMetricEvidence";

interface Props {
  air: AirQualityResponse | null;
  dustboy: DustboyResponse | null;
  fires: CnxFiresResponse | null;
  twin: CnxTwinResponse | null;
  riverGauges: RiverGauge[];
  flights: FetchResult | null;
  rain?: RainResponse | null;
  social: SocialListeningResponse | null;
  onOpenMap: () => void;
  onOpenMetric: (id: ExecutiveMetric["id"]) => void;
  onOpenBrief: () => void;
  onOpenEmergency: () => void;
  onOpenData: () => void;
}

const ICONS: Record<ExecutiveMetric["id"], LucideIcon> = { water: Waves, air: Wind, fire: Flame, mobility: Plane };
const TIME_OPTS: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Bangkok", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
};
const SOURCE_TIME: Record<Lang, Intl.DateTimeFormat> = {
  th: new Intl.DateTimeFormat("th-TH", TIME_OPTS),
  en: new Intl.DateTimeFormat("en-GB", TIME_OPTS),
};

function sourceTime(value: string | null | undefined, lang: Lang): string | null {
  const date = Date.parse(value ?? "");
  if (!Number.isFinite(date)) return null;
  return lang === "en" ? `${SOURCE_TIME.en.format(date)} (Bangkok)` : `${SOURCE_TIME.th.format(date)} น. (กรุงเทพฯ)`;
}

function safeLink(value: string | undefined): string | null {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch { return null; }
}

function Metric({ metric, district, cityGap, onOpen }: {
  metric: ExecutiveMetric;
  district?: ExecutiveDistrict;
  cityGap: string | null;
  onOpen: () => void;
}) {
  const { lang, t } = useLang();
  const Icon = ICONS[metric.id];
  const observedAt = district ? district.observedAt : metric.observedAt;
  const date = sourceTime(observedAt, lang);
  const source = district ? "CMU DustBoy ground sensors" : metric.source;
  const urgency = {
    watch: t("เฝ้าระวัง", "Watch"),
    alert: t("ตรวจเร่งด่วน", "Check urgently"),
    critical: t("วิกฤต", "Critical"),
  };
  const warning = metric.level === "watch" || metric.level === "alert" || metric.level === "critical" ? urgency[metric.level] : null;
  const value = district
    ? `${t(district.th, district.en)} · PM2.5 ${district.pm25} µg/m³`
    : metric.state === "current" ? `${t(metric.locationTh ?? "", metric.locationEn ?? "")} ${metric.value} ${metricUnit(metric.unit, lang)}`.trim()
      : t(metric.summaryTh, metric.summaryEn);
  return <CnxDisclosure headline={<>
    <span className="flex items-start gap-2 font-semibold"><Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cool)]" />{t(metric.titleTh, metric.titleEn)} · {value}{warning && ` · ${warning}`}</span>
    {cityGap && <span className="block font-semibold">{cityGap}</span>}
    <span className="block text-xs text-[var(--dim)]">{source} · {date ? <time dateTime={observedAt!}>{date}</time> : t("ยังยืนยันเวลาสังเกตไม่ได้", "Observation time unverified")}</span>
    <span className="block text-xs">{t(metric.actionTh, metric.actionEn)}</span>
  </>}>
    <p className="max-w-[65ch] text-sm text-[var(--dim)]">{t(metric.summaryTh, metric.summaryEn)}</p>
    {district && <p className="mt-1 max-w-[65ch] text-xs text-[var(--dim)]">{t("PM2.5 เฉลี่ยจากสถานี", "Station mean PM2.5")} {metric.value} µg/m³ · {metric.source} · {sourceTime(metric.observedAt, lang)}</p>}
    <button type="button" onClick={onOpen} className="inline-flex min-h-11 items-center gap-2 text-left text-sm font-semibold text-[var(--cool)] underline">
      {metric.id === "air" ? t("ดูหลักฐานคุณภาพอากาศ", "View air-quality evidence") : t("ดูตำแหน่งและแหล่งข้อมูล", "View locations and sources")}<ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" />
    </button>
  </CnxDisclosure>;
}

export default function CNXExecutiveOverview({ air, dustboy, fires, twin, riverGauges, flights, rain = null, social, onOpenMap, onOpenMetric, onOpenBrief, onOpenEmergency, onOpenData }: Props) {
  const { lang, t } = useLang();
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const brief = useMemo(() => buildExecutiveBrief({ air, dustboy, fires, twin, riverGauges, flights, rain, now: clock }), [air, dustboy, fires, twin, riverGauges, flights, rain, clock]);
  const news = (social?.items ?? []).filter((item) => item.tone !== "demo").slice(0, 4);
  const districtLead = leadingAirDistrict(brief);
  const cityGap = brief.cityRiver.state === "current" ? null : brief.cityRiver.state === "stale"
    ? t("ข้อมูลสถานี P.1 เก่า · ยืนยันระดับน้ำในเมืองกับชลประทาน", "P.1 is stale · Confirm city river level with irrigation staff")
    : t("P.1 ไม่มีค่าปัจจุบัน · ยืนยันระดับน้ำในเมืองกับชลประทาน", "No current P.1 reading · Confirm city river level with irrigation staff");
  const districtMax = Math.max(1, ...brief.districts.map((district) => district.pm25));

  return (
    <section lang={lang} aria-label={t("ภาพรวมเชียงใหม่เพื่อการตัดสินใจ", "Chiang Mai overview for decisions")} className="mx-auto w-full max-w-[960px] px-4 pb-6 pt-3 text-[var(--ink)] sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="font-display text-[24px] font-semibold leading-tight tracking-[-0.025em] sm:text-[28px]">{t("เชียงใหม่ ในภาพเดียว", "Chiang Mai at a glance")}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onOpenBrief} className="inline-flex min-h-11 items-center gap-2 bg-[var(--cool)] px-3 py-2 text-[14px] font-semibold text-[var(--bg)]"><FileText aria-hidden="true" className="h-4 w-4" />{t("สรุปผู้ว่าฯ", "Governor brief")}<ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button>
          <button type="button" onClick={onOpenMap} className="inline-flex min-h-11 items-center gap-2 border border-[var(--line)] px-3 py-2 text-[14px] font-semibold hover:bg-[var(--bg-raised)]"><Map aria-hidden="true" className="h-4 w-4" />{t("เปิดแผนที่", "Open map")}</button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] sm:text-[14px]">
        <span className="inline-flex items-center gap-2"><Check aria-hidden="true" className="h-4 w-4 text-[var(--cool)]" />{t(`${brief.observedCount} ด้านมีหลักฐานในกรอบเวลา`, `${brief.observedCount} ${brief.observedCount === 1 ? "area has" : "areas have"} evidence within the time window`)}</span>
        {brief.unknownCount > 0 && <span className="inline-flex items-center gap-2 text-[var(--dim)]"><Radio aria-hidden="true" className="h-4 w-4" />{t(`${brief.unknownCount} ด้านยังประเมินระดับไม่ได้`, `${brief.unknownCount} ${brief.unknownCount === 1 ? "area" : "areas"} not yet assessable`)}</span>}
        {brief.attentionCount > 0 && <span className="text-[var(--ink)]">{t(`${brief.attentionCount} ด้านควรติดตามเป็นพิเศษ`, `${brief.attentionCount} ${brief.attentionCount === 1 ? "area needs" : "areas need"} close attention`)}</span>}
      </div>

      <div className="mt-2 border-t border-[var(--line)]">
        {priorityMetrics(brief).map(metric => <Metric key={metric.id} metric={metric} district={metric.id === "air" ? districtLead : undefined} cityGap={metric.id === "water" ? cityGap : null} onOpen={() => onOpenMetric(metric.id)} />)}
      </div>
      <CnxDisclosure headline={t(`ข้อมูลรายอำเภอ · DustBoy ${brief.measuredDistrictCount} อำเภอ`, `District readings · DustBoy covers ${brief.measuredDistrictCount} measured districts`)}>
          <p className="mt-3 text-[14px] leading-relaxed text-[var(--dim)]">{t("เรียงจากค่า PM2.5 เฉลี่ยสูงสุดเฉพาะสถานีที่ใช้ได้ในเชียงใหม่ ไม่ใช่ตัวแทนทุกพื้นที่ของอำเภอ", "Ranked by highest average PM2.5 from usable Chiang Mai stations only; not representative of every part of a district.")}</p>
          {brief.districts.length === 0 ? <p className="mt-4 border-t border-[var(--line)] pt-3 text-[15px] leading-relaxed">{t("ยังไม่มีข้อมูลตรวจวัดรายอำเภอที่ผ่านเงื่อนไข จึงไม่จัดอันดับพื้นที่", "No district readings pass the checks yet, so no areas are ranked.")}</p> : <ol className="mt-4 space-y-4">{brief.districts.slice(0, 5).map((district, index) => <li key={district.th}><div className="flex items-baseline justify-between gap-3"><span className="text-[16px] font-semibold"><span className="mr-2 font-mono text-[12px] font-normal text-[var(--dim)]">0{index + 1}</span>{t(district.th, district.en)}</span><span className="shrink-0 font-mono text-[18px] tabular-nums">{district.pm25.toFixed(1)}<span className="ml-1 text-[11px] font-normal text-[var(--dim)]">µg/m³</span></span></div><div aria-hidden="true" className="mt-2 h-1 bg-[var(--line)]"><div className="h-full bg-[var(--cool)]" style={{ width: `${Math.max(2, Math.min(100, district.pm25 / districtMax * 100))}%` }} /></div><p className="mt-2 text-[12px] leading-relaxed text-[var(--dim)]">{t(`${district.sensors} สถานี`, `${district.sensors} ${district.sensors === 1 ? "station" : "stations"}`)} · {sourceTime(district.observedAt, lang) ?? t("ไม่ทราบเวลาสังเกต", "observation time unknown")}</p></li>)}</ol>}
          <button type="button" onClick={onOpenMap} className="mt-4 inline-flex min-h-11 items-center gap-2 text-left text-[14px] font-semibold text-[var(--cool)]"><span>{t("ดูสถานีและช่องว่างบนแผนที่", "See stations and gaps on the map")}</span><ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" /></button>
      </CnxDisclosure>

      <CnxDisclosure headline={t("เสียงจากพื้นที่และสื่อ", "Local voices and media")}>
        <p className="max-w-[65ch] text-sm text-[var(--dim)]">{t("รายการข่าวเป็นบริบท ไม่ใช่การยืนยันเหตุการณ์จากหน่วยงาน", "News coverage provides public context. Verify incidents with the responsible agency.")}</p>
        {news.length === 0 ? <p className="mt-4 border-y border-[var(--line)] py-4 text-[15px] text-[var(--dim)]">{social?.provenance === "unavailable" ? t("ยังเข้าถึงแหล่งข่าวไม่ได้ จึงไม่มีรายการข่าวให้ยืนยัน", "The news sources cannot be reached yet, so there are no items to verify.") : t("ยังไม่มีรายการข่าวที่แสดงได้", "No news items to show yet.")}</p> : <div className="mt-6 grid gap-x-8 md:grid-cols-2">{news.map((item) => { const href = safeLink(item.url); const date = sourceTime(item.publishedAt, lang); return <article key={`${item.id}:${item.url ?? ""}`} className="min-w-0 border-t border-[var(--line)] py-5"><div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--dim)]"><span className="font-medium text-[var(--cool)]">{item.source === "google-news" ? "Google News" : item.source === "gdelt" ? "GDELT" : item.source}</span><span>{date ? <time dateTime={item.publishedAt}>{date}</time> : t("ไม่ทราบเวลาเผยแพร่", "publication time unknown")}</span></div><h3 lang={item.lang} className="text-[17px] font-semibold leading-relaxed [overflow-wrap:anywhere]">{href ? <a href={href} target="_blank" rel="noreferrer" className="group inline-flex min-h-11 items-start gap-3 hover:text-[var(--cool)]"><span className="line-clamp-3" title={item.title}>{item.title}</span><ArrowUpRight aria-hidden="true" className="mt-1.5 h-4 w-4 shrink-0" /></a> : item.title}</h3></article>; })}</div>}
        {social?.unavailableReason && <details className="mt-3 text-[13px] leading-relaxed text-[var(--dim)]"><summary className="min-h-11 cursor-pointer py-3">{t("ข้อจำกัดการเข้าถึงแหล่งข่าว", "News source access limits")}</summary><p>{social.unavailableReason}</p></details>}
      </CnxDisclosure>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-4"><p className="max-w-[42rem] text-[14px] leading-relaxed text-[var(--dim)]">{t("แสดงแหล่งที่มา เวลาเมื่อมี และช่องว่างของข้อมูล ข้อมูลที่ขาดไม่ได้แปลว่าสถานการณ์ปลอดภัย", "Sources, times where available, and data gaps are shown. Missing data does not mean the situation is safe.")}</p><button type="button" onClick={onOpenEmergency} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><Phone aria-hidden="true" className="h-4 w-4 text-[var(--cool)]" />{t("หมายเลขฉุกเฉิน", "Emergency contacts")}</button><button type="button" onClick={onOpenData} className="inline-flex min-h-11 shrink-0 items-center gap-2 border border-[var(--line)] px-3 py-2 text-[14px] font-semibold text-[var(--cool)]">{t("เปิดคลังข้อมูล", "Open the data library")}<ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button></div>
    </section>
  );
}
