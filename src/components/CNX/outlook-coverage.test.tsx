// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { __resetLangForTests } from "../../hooks/useLang";
import type { AirOutlook, ProvinceOutlook } from "../../lib/cnx/outlook";
import CnxOutlookPanel from "./CNXOutlookPanel";

let root: Root; let container: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); __resetLangForTests(null); vi.unstubAllGlobals(); });
const row = (n: number, overrides: Partial<AirOutlook> = {}): AirOutlook => ({
  district: {nameTh: `ทดสอบ${n}`, nameEn: `District ${n}`, rain6h: 0, rain24h: 0, rain48h: 0, peakRainMmH: 0, peakRainAt: null, pm25Peak: 32, pm25PeakAt: 1890000000},
  level: "watch", peak: 32, peakAt: 1890000000, point: {lat: 18 + n / 10, lon: 99}, ...overrides,
});
async function render(air: AirOutlook[], lang: "en" | "th") {
  __resetLangForTests(lang); const onShowOnMap = vi.fn();
  const outlook: ProvinceOutlook = {available: true, fetchedAt: new Date().toISOString(), rain: [], air, wettest: null, dirtiest: null, hasPm25: true};
  await act(async () => root.render(createElement(CnxOutlookPanel, {outlook, shelters: null, onShowOnMap})));
  return onShowOnMap;
}
it.each(["en", "th"] as const)("preserves all eight affected districts and their map actions while sharing identical advice in %s", async lang => {
  const air = Array.from({length: 8}, (_, n) => row(n + 1));
  const onShowOnMap = await render(air, lang);
  expect(container.querySelectorAll("li")).toHaveLength(1);
  const buttons = [...container.querySelectorAll("button")];
  expect(buttons).toHaveLength(8);
  for (const a of air) expect(container.textContent).toContain(lang === "en" ? a.district.nameEn : a.district.nameTh);
  expect((container.textContent?.match(lang === "en" ? /Advise at-risk groups/g : /แจ้งกลุ่มเสี่ยง/g) ?? [])).toHaveLength(1);
  await act(async () => { buttons[7].click(); });
  expect(onShowOnMap).toHaveBeenCalledWith({...air[7].point, amphoeTh: null});
  expect(container.textContent).toContain(lang === "en" ? "CAMS model" : "แบบจำลอง CAMS");
  expect(container.textContent).toContain(lang === "en" ? "not a measurement" : "ไม่ใช่ค่าวัด");
});
it("does not merge districts with different peaks, forecast times or concern levels", async () => {
  await render([row(1), row(2, {peak: 33}), row(3, {peakAt: 1890003600}), row(4, {level: "alert"})], "en");
  expect(container.querySelectorAll("li")).toHaveLength(4);
  expect((container.textContent?.match(/Advise at-risk groups/g) ?? [])).toHaveLength(4);
  expect(container.querySelectorAll("button")).toHaveLength(4);
});
