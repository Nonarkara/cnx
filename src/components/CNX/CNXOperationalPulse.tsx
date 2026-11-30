"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Flame, Plane, Waves, Wind } from "lucide-react";
import type { AirQualityResponse, CnxFiresResponse } from "../../types/cnx";
import type { DustboyResponse } from "../../lib/cnx/dustboy";
import type { RiverGauge } from "../../lib/cnx/river-level";
import type { CnxTwinResponse } from "../../lib/cnx/twin";
import type { FetchResult } from "../../lib/cnx/opensky";
import type { RainResponse } from "../../lib/cnx/rain";
import { buildExecutiveBrief } from "../../lib/cnx/executive-brief";
import { useLang } from "../../hooks/useLang";
import type { Lang } from "../../lib/i18n";
import { metricUnit } from "./CNXMetricEvidence";

interface Props {
  air: AirQualityResponse | null;
  dustboy: DustboyResponse | null;
  fires: CnxFiresResponse | null;
  twin: CnxTwinResponse | null;
  riverGauges: RiverGauge[];
  flights: FetchResult | null;
  rain?: RainResponse | null;
  onOpenMetric: (id: "water" | "air" | "fire" | "mobility") => void;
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
  return <section lang={lang} aria-label={t("สภาพที่วัดได้ในพื้นที่", "Measured operational conditions")} className="relative z-40 grid shrink-0 grid-cols-2 border-b border-[var(--line)] bg-[var(--bg-raised)] md:grid-cols-4 md:px-3 lg:flex lg:flex-wrap lg:items-center lg:gap-x-3">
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
      return <button key={metric.id} type="button" data-pulse-metric={metric.id} aria-label={description} onClick={() => onOpenMetric(metric.id)} title={description} className="flex min-h-11 min-w-0 flex-col items-start justify-center px-3 py-1 text-left transition-colors hover:bg-[var(--bg-surface)] lg:flex-row lg:flex-wrap lg:items-baseline lg:justify-start lg:gap-x-1.5 md:px-0 md:max-lg:pr-3">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-1">
          <Icon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 self-center ${concern ? LEVEL_TEXT[metric.level] : "text-[var(--cool)]"}`} />
          <span className="text-[12px] text-[var(--dim)]">{label}</span>
          <span className={compactUnit.length <= 14 ? "whitespace-nowrap" : undefined}><span className="font-mono text-[18px] leading-tight tabular-nums text-[var(--ink)]">{metric.value}</span>{" "}<span className="text-[11px] text-[var(--dim)]">{compactUnit}</span></span>
        </span>
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-1 text-[11px] leading-snug text-[var(--dim)]">
          {showState && <span className={concern ? `font-semibold ${LEVEL_TEXT[metric.level]}` : undefined}>{state}</span>}
          {compactContext && <span>{compactContext}</span>}
          {at && <>{(showState || compactContext) && <span aria-hidden="true">·</span>}<time dateTime={metric.observedAt!}>{at}</time></>}
        </span>
      </button>;
    })}
    {children}
  </section>;
}
