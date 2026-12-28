"use client";

import { useEffect, useState } from "react";

/** Small "Cairo 11:07" clock, like the one on offradius.com. */
export default function CairoTime() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()));
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, []);
  return <div className="sidebar-time">Cairo {now ?? "--:--"}</div>;
}
