"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-reads the page's numbers every 30 seconds and whenever the tab comes back into view. Paused while printing. */
export default function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let printing = false;
    let hold = 0; // ignore refreshes until this time (ms), so closing the print dialog doesn't trigger one
    const refresh = () => {
      if (printing || Date.now() < hold || document.visibilityState !== "visible") return;
      router.refresh();
    };
    const before = () => { printing = true; };
    const after = () => { printing = false; hold = Date.now() + 3000; };
    const timer = setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [router, seconds]);
  return null;
}
