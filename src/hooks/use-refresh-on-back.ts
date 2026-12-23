"use client";

import { useEffect, useRef } from "react";

/** How soon after a Back/Forward press a page that shows up counts as reached by it. */
const BACK_WINDOW_MS = 2000;

let lastPopStateAt = 0;
if (typeof window !== "undefined") {
  // Back and Forward (the browser's buttons, and router.back()) fire popstate before the page is shown.
  window.addEventListener("popstate", () => {
    lastPopStateAt = Date.now();
  });
}

/**
 * Calls `onBack` when the user returns to this page with Back or Forward.
 *
 * With `cacheComponents` (next.config.ts), Next keeps a page the user left alive in a
 * hidden React Activity and restores it as it was: state set from the URL on first
 * render (form dates, filters) would come back stale. Its effects are torn down while
 * hidden and run again when it is shown, so this effect runs on each return; refs
 * survive, which tells a return apart from the first mount. A page restored from the
 * browser's back/forward cache (after leaving the app) is covered by `pageshow`.
 */
export function useRefreshOnBack(onBack: () => void) {
  const callback = useRef(onBack);
  const mounted = useRef(false);

  useEffect(() => {
    callback.current = onBack;
  });

  useEffect(() => {
    if (mounted.current && Date.now() - lastPopStateAt < BACK_WINDOW_MS) callback.current();
    mounted.current = true;
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) callback.current();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
}
