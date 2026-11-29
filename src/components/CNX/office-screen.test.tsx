// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { __resetLangForTests } from "../../hooks/useLang";
import CnxOfficeScreen from "./CNXOfficeScreen";
vi.mock("./CNXYouTubeCoverage", () => ({ default: () => null }));
let root: Root;
let container: HTMLDivElement;
let unmounted: boolean;
let descriptor: PropertyDescriptor | undefined;
function fakeLock() {
  const lock = new EventTarget() as EventTarget & { released: boolean; release: ReturnType<typeof vi.fn> };
  lock.released = false;
  lock.release = vi.fn(async () => { lock.released = true; lock.dispatchEvent(new Event("release")); });
  return lock;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); __resetLangForTests("en");
  descriptor = Object.getOwnPropertyDescriptor(navigator, "wakeLock");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container); unmounted = false;
});
afterEach(async () => {
  if (!unmounted) await act(async () => root.unmount()); container.remove();
  if (descriptor) Object.defineProperty(navigator, "wakeLock", descriptor); else Reflect.deleteProperty(navigator, "wakeLock");
  vi.unstubAllGlobals();
});
const render = () => act(async () => root.render(<CnxOfficeScreen tiles={[]} onClose={() => {}} />));
const click = () => act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Keep screen awake")!.click());
it("releases a late screen-lock grant when the office screen has already closed", async () => {
  const lock = fakeLock(); let grant!: (value: unknown) => void;
  const pending = new Promise(resolve => { grant = resolve; });
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: vi.fn(() => pending) } });
  await render(); await click();
  await act(async () => root.unmount()); unmounted = true;
  await act(async () => { grant(lock); await pending; });
  expect(lock.release).toHaveBeenCalledTimes(1);
});
it("lets the user reacquire a lock released by the browser", async () => {
  const first = fakeLock(); const second = fakeLock();
  const request = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
  await render(); await click();
  expect(container.textContent).toContain("Screen stays awake");
  await act(async () => first.release());
  await click();
  expect(request).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("Screen stays awake");
});
