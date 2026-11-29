// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AboutPageHeader } from "./CNXPageChrome";
import { __resetLangForTests } from "../../hooks/useLang";
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  __resetLangForTests("en");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); __resetLangForTests(null); vi.unstubAllGlobals(); });
it.each(["about", "research"] as const)("identifies the actual %s page and keeps the return link honest", async page => {
  await act(async () => root.render(<AboutPageHeader page={page} />));
  const selected = host.querySelectorAll('a[aria-current="page"]');
  expect(selected).toHaveLength(1);
  expect(selected[0].getAttribute("href")).toBe(`/cnx/${page}`);
  const back = host.querySelector('a[aria-label="Back to the war room"]')!;
  expect(back.getAttribute("href")).toBe("/cnx");
  expect(back.textContent).toContain("Map");
  expect(back.textContent).not.toContain("Manual");
});
