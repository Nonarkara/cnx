// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDisclosure } from "../../hooks/useDisclosure";
import { claimExclusiveOverlay } from "../../lib/cnx/exclusive-overlay";

function Fixture() {
  const disclosure = useDisclosure("navigation-menu");
  return <><details ref={disclosure.ref} onToggle={disclosure.onToggle}><summary>Menu</summary><button onClick={() => disclosure.close(true)}>Action</button></details><button>Outside</button></>;
}
let root: Root;
let host: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Fixture />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function open() {
  const details = host.querySelector("details")!;
  await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
  return details;
}
describe("navigation disclosure lifecycle", () => {
  it("closes when a map inspector opens, while its own claim keeps it open", async () => {
    const details = await open();
    expect(details.open).toBe(true);
    act(() => claimExclusiveOverlay("navigation-menu"));
    expect(details.open).toBe(true);
    act(() => claimExclusiveOverlay("map-layers"));
    expect(details.open).toBe(false);
  });
  it("Escape from a menu item closes and returns keyboard focus to its summary", async () => {
    const details = await open();
    host.querySelector("button")!.focus();
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => document.activeElement!.dispatchEvent(event));
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(details.querySelector("summary"));
    expect(event.defaultPrevented).toBe(true);
  });
  it("outside pointer closes without stealing focus; a menu action returns a visible focus target", async () => {
    const details = await open();
    const outside = host.querySelectorAll("button")[1];
    outside.focus();
    act(() => outside.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(outside);
    await open();
    act(() => host.querySelector("button")!.click());
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(details.querySelector("summary"));
  });
});
