"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Flame, Plane, Waves, Wind } from "lucide-react";
import type { AirQualityResponse, CnxFiresResponse } from "../../types/cnx";
import type { DustboyResponse } from "../../lib/cnx/dustboy";
import type { RiverGauge } from "../../lib/cnx/river-level";
import type { CnxTwinResponse } from "../../lib/cnx/twin";
import type { FetchResult } from "../../lib/cnx/opensky";
import type { RainResponse } from "../../lib/cnx/rain";
import { buildExecutiveBrief, leadingAirDistrict, priorityMetrics } from "../../lib/cnx/executive-brief";
import { useLang } from "../../hooks/useLang";
import type { Lang } from "../../lib/i18n";
import { useOfficialWarnings } from "../../hooks/useOfficialWarnings";
import { currentOfficialAlerts, capWindow } from "../../lib/cnx/official-watch";
import { useDisclosure } from "../../hooks/useDisclosure";
import { metricUnit } from "./CNXMetricEvidence";

interface Props {
  air: AirQualityResponse | null;
  dustboy: DustboyResponse | null;
  fires: CnxFiresResponse | null;
  twin: CnxTwinResponse | null;
  riverGauges: RiverGauge[];
  flights: FetchResult | null;
  rain?: RainResponse | null;
  onOpenMetric: (id: "water" | "air" | "fire" | "mobility" | "watch") => void;
  children?: ReactNode;
}
const icons = { water: Waves, air: Wind, fire: Flame, mobility: Plane };
/** Each concern level keeps its own signal colour; the word beside it carries the meaning. */
const LEVEL_TEXT: Record<string, string> = { watch: "text-[var(--sev-watch)]", alert: "text-[var(--sev-alert)]", critical: "text-[var(--sev-critical)]" };
const TIME: Record<Lang, Intl.DateTimeFormat> = {
  th: new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false }),
  en: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false }),
};

export default function CnxOperationalPulse({ onOpenMetric, children, ...input }: Props) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const { lang, t } = useLang();
  const brief = buildExecutiveBrief({ ...input, now });
  const evidence = useDisclosure("pulse-metrics");
  const warnings = useOfficialWarnings();
  const alerts = currentOfficialAlerts(warnings, now.getTime()) ?? [];
  const lead = priorityMetrics(brief)[0];
  const leadDistrict = lead.id === "air" ? leadingAirDistrict(brief) : undefined;
  const cityGap = brief.cityRiver.state !== "current";
  const cityLabel = brief.cityRiver.state === "stale" ? t("P.1 ข้อมูลเก่า", "P.1 stale") : t("P.1 ไม่มีค่าปัจจุบัน", "No current P.1 reading");
  const leadStamp = leadDistrict ? leadDistrict.observedAt : lead.state === "current" ? lead.observedAt : null;
  const leadTime = leadStamp && Number.isFinite(Date.parse(leadStamp)) ? TIME[lang].format(Date.parse(leadStamp)) : null;
  const leadSource = leadDistrict ? "CMU DustBoy" : lead.source;
  const leadValue = leadDistrict
    ? `${t(leadDistrict.th, leadDistrict.en)} · PM2.5 ${leadDistrict.pm25} µg/m³`
    : lead.state === "current"
      ? `${lead.id === "water" ? t(lead.contextTh ?? lead.titleTh, lead.contextEn ?? lead.titleEn) : t(lead.titleTh, lead.titleEn)} · ${lead.value} ${metricUnit(lead.unit, lang)}`
      : lead.id === "water" && cityGap ? cityLabel : `${t(lead.titleTh, lead.titleEn)} · ${t(lead.summaryTh, lead.summaryEn)}`;
  return <>
    {alerts.length > 0 && <ul aria-label={t("ประกาศเตือนภัย TMD", "TMD warnings in force")} className="border-b border-[var(--line)] bg-[var(--bg)] px-2">
      {alerts.map(alert => <li key={alert.identifier}>
        <button type="button" onClick={() => onOpenMetric("watch")} className="cnx-compact-control text-left text-sm font-semibold text-[var(--danger)] hover:underline">
          TMD · {t(alert.headline_th ?? "ประกาศเตือนภัย", alert.headline_en ?? alert.event)} · {capWindow(alert.effective, alert.expires, lang)}
        </button>
      </li>)}
    </ul>}
    <section lang={lang} data-surface="cnx-pulse" aria-label={t("สภาพที่วัดได้ในพื้นที่", "Measured operational conditions")} className="relative z-40 flex shrink-0 items-center gap-x-2 border-b border-[var(--line)] bg-[var(--bg-raised)] px-2 sm:px-3">
    <button type="button" onClick={() => onOpenMetric(lead.id)} aria-label={`${leadValue} · ${t(lead.summaryTh, lead.summaryEn)} · ${leadSource}${leadTime ? ` · ${leadTime}` : ""}`} className="cnx-compact-control min-w-0 max-w-[65ch] text-left text-[13px] font-semibold leading-snug hover:underline">
      {leadValue}
      {lead.level !== "good" && lead.level !== "unknown" && <span className="ml-1 text-xs text-[var(--ink)]">· {lead.level === "critical" ? t("วิกฤต", "Critical") : lead.level === "alert" ? t("ตรวจเร่งด่วน", "Check urgently") : t("เฝ้าระวัง", "Watch")}</span>}
      {leadTime && <span className="ml-1 whitespace-nowrap text-xs font-normal text-[var(--dim)]">· <time dateTime={leadStamp!}>{leadTime}</time></span>}
    </button>
    {cityGap && (lead.id !== "water" || lead.source === "ThaiWater rain gauges") && <button type="button" onClick={() => onOpenMetric("water")} className="cnx-compact-control max-w-[7.5rem] shrink-0 text-left text-xs text-[var(--dim)] hover:underline">{cityLabel}</button>}
    <details ref={evidence.ref} onToggle={evidence.onToggle} className="ml-auto shrink-0">
      <summary className="cnx-compact-control flex cursor-pointer list-none items-center gap-1 text-xs font-semibold [&::-webkit-details-marker]:hidden">{t("ค่าที่วัด", "Readings")}<ChevronDown aria-hidden="true" className="h-3.5 w-3.5" /></summary>
      <div className="absolute inset-x-0 top-full grid max-h-[55dvh] gap-px overflow-y-auto border border-[var(--line)] bg-[var(--bg)] p-2 sm:left-auto sm:right-2 sm:w-[28rem]">
    {brief.metrics.map((metric) => {
      const Icon = icons[metric.id];
      const concern = ["watch", "alert", "critical"].includes(metric.level);
      const observed = metric.observedAt ? Date.parse(metric.observedAt) : NaN;
      const state = metric.state === "stale" ? t("ข้อมูลเก่า", "Stale data") : metric.state === "unavailable" ? t("ยังไม่มีข้อมูล", "No data yet") : metric.level === "critical" ? t("วิกฤต", "Critical") : metric.level === "alert" ? t("ตรวจสอบเร่งด่วน", "Check urgently") : metric.level === "watch" ? t("เฝ้าระวัง", "Watch") : metric.level === "unknown" ? t("ยังประเมินไม่ได้", "Cannot assess yet") : t("ติดตามต่อเนื่อง", "Keep monitoring");
      const summary = t(metric.summaryTh, metric.summaryEn);
      const at = Number.isFinite(observed) ? `${TIME[lang].format(observed)}${lang === "th" ? " น." : ""}` : null;
      const unit = metricUnit(metric.unit, lang);
      const compactUnit = metric.unit === "ม. ต่ำกว่าตลิ่ง" ? t("ม. ↓ ตลิ่ง", "m ↓ bank")
        : metric.unit === "ม. เหนือตลิ่ง" ? t("ม. ↑ ตลิ่ง", "m ↑ bank")
        : metric.unit === "ม. ถึงตลิ่ง" ? t("ม. = ตลิ่ง", "m = bank")
        : metric.unit === "detections / 24h" ? t("/ 24 ชม.", "/ 24 h") : unit;
      const label = metric.id === "water" ? t("น้ำ", "Water") : metric.id === "air" ? "PM2.5"
        : metric.id === "fire" ? t("จุดร้อน", "Hotspots") : t(metric.titleTh, metric.titleEn);
      const context = metric.contextTh ? t(metric.contextTh, metric.contextEn ?? metric.contextTh) : "";
      // The selected gauge and a stale P.1 remain visible. The full station
      // name, datum and scope are in the metric's existing evidence view.
      const parts = context.split(" · ");
      const compactContext = metric.id === "water" && parts.length > 1
        ? [parts[0], ...parts.slice(1).filter(part => part.includes("P.1"))].join(" · ") : context;
      const showState = metric.state !== "current" || metric.level !== "good";
      const description = `${t(metric.titleTh, metric.titleEn)} ${metric.value} ${unit} · ${state}. ${summary} · ${metric.source}${at ? ` · ${at}` : ""}`;
      return <button key={metric.id} type="button" data-pulse-metric={metric.id} aria-label={description} onClick={() => { if (evidence.ref.current) evidence.ref.current.open = false; onOpenMetric(metric.id); }} title={description} className="cnx-compact-control flex min-w-0 flex-col items-start justify-center px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-surface)] md:flex-row md:flex-wrap md:items-baseline md:justify-start md:gap-x-1.5 md:px-0 md:max-xl:pr-3">
        <span className="flex max-w-full items-center gap-x-1">
          <Icon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 self-center ${concern ? LEVEL_TEXT[metric.level] : "text-[var(--cool)]"}`} />
          <span className="text-[12px] text-[var(--dim)]">{label}</span>
        </span>
          <span className="max-w-full"><span className="font-mono text-[18px] leading-tight tabular-nums text-[var(--ink)]">{metric.value}</span>{" "}<span className="text-[11px] text-[var(--dim)]">{compactUnit}</span></span>
        <span className="flex max-w-full min-w-0 flex-wrap items-baseline gap-x-1 text-[11px] leading-snug text-[var(--dim)]">
          {showState && <span className={concern ? `font-semibold ${LEVEL_TEXT[metric.level]}` : undefined}>{state}</span>}
          {compactContext && <span>{compactContext}</span>}
          {at && <>{(showState || compactContext) && <span aria-hidden="true">·</span>}<time dateTime={metric.observedAt!}>{at}</time></>}
        </span>
      </button>;
    })}
      </div>
    </details>
    {children}
  </section></>;
}
