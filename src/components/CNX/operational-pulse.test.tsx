// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { __resetLangForTests } from "../../hooks/useLang";
import CnxOperationalPulse from "./CNXOperationalPulse";

vi.mock("../../hooks/useOfficialWarnings", () => ({ useOfficialWarnings: () => null }));
vi.mock("../../lib/cnx/executive-brief", async importOriginal => ({
  ...await importOriginal<typeof import("../../lib/cnx/executive-brief")>(),
  buildExecutiveBrief: () => ({ cityRiver: { state: "stale", observedAt: "2026-11-29T00:00:00Z" }, districts: [], metrics: [{
  id: "water", titleTh: "ระดับน้ำ", titleEn: "Water level", value: "2.75", unit: "ม. ต่ำกว่าตลิ่ง",
  state: "current", level: "good", source: "ThaiWater · HII · CHM004", observedAt: "2026-11-30T00:00:00Z",
  contextTh: "CHM004 · เชียงดาว · P.1 ข้อมูลเก่า", contextEn: "CHM004 · Chiang Dao · P.1 stale",
  summaryTh: "ไม่ครอบคลุมทั้งจังหวัด · ค่า P.1 เก่า ยังยืนยันสภาพในเมืองไม่ได้",
  summaryEn: "Not province-wide · P.1 is old; city conditions cannot be confirmed",
}] }) }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); __resetLangForTests(null); vi.unstubAllGlobals();
});
it.each(["en", "th"] as const)("keeps the gauge, P.1 caveat and observation clock visible in %s and opens complete metric evidence", async lang => {
  __resetLangForTests(lang);
  const onOpenMetric = vi.fn();
  await act(async () => root.render(createElement(CnxOperationalPulse, {
    air: null, dustboy: null, fires: null, twin: null, riverGauges: [], flights: null, onOpenMetric,
  })));
  const button = container.querySelector("button")!;
  expect(button.textContent).toContain("CHM004");
  expect(button.textContent).toContain(lang === "en" ? "P.1 stale" : "P.1 ข้อมูลเก่า");
  expect(button.querySelector("time")?.dateTime).toBe("2026-11-30T00:00:00Z");
  expect(button.getAttribute("aria-label")).toContain(lang === "en" ? "city conditions cannot be confirmed" : "ยังยืนยันสภาพในเมืองไม่ได้");
  expect(button.getAttribute("aria-label")).toContain(lang === "en" ? "m below bank" : "ม. ต่ำกว่าตลิ่ง");
  await act(async () => button.click());
  expect(onOpenMetric).toHaveBeenCalledWith("water");
});
