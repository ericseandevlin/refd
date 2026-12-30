"use client";

import { useSyncExternalStore } from "react";

/** The board's wide-desktop breakpoint (#1331): wide enough for the finds list and the detail pane side by side. */
const QUERY = "(min-width: 1280px)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/**
 * True when the window is wide enough for the split board (#1331): list on the left, the selected
 * find in a pane on the right. Narrower widths keep the slide-in drawer. False while the server
 * renders; the first client render corrects it.
 */
export function useSplitView(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}
