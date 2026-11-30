"use client";

import { useCallback, useEffect, useRef, type SyntheticEvent } from "react";
import { claimExclusiveOverlay, onExclusiveOverlay, type ExclusiveOverlayId } from "../lib/cnx/exclusive-overlay";

/** Native disclosures retain keyboard semantics and share the map's inspector slot. */
export function useDisclosure(id: ExclusiveOverlayId) {
  const ref = useRef<HTMLDetailsElement>(null);
  const close = useCallback((restoreFocus = false) => {
    const element = ref.current;
    if (!element?.open) return;
    element.open = false;
    if (restoreFocus) element.querySelector<HTMLElement>("summary")?.focus();
  }, []);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      const element = ref.current;
      if (event.key !== "Escape" || !element?.open || event.defaultPrevented) return;
      const inside = element.contains(document.activeElement);
      close(inside);
      event.preventDefault();
    };
    const unsubscribe = onExclusiveOverlay(id, () => close());
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      unsubscribe();
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [id, close]);
  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open) claimExclusiveOverlay(id);
  };
  return { ref, close, onToggle };
}
