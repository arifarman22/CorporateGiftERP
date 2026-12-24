"use client";

import { useEffect, useState } from "react";

const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", ...options });
const TIME = part({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h12" });
const DAY = part({ weekday: "short", day: "2-digit", month: "short", year: "numeric" });

/** Digital clock of the top bar: the time and date in Bangladesh. */
export function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time dateTime={now.toISOString()} className="hidden flex-col items-center rounded-md border border-white/25 bg-black/20 px-2.5 py-1 leading-none text-white tabular-nums sm:flex">
      <span className="text-[15px] font-semibold tracking-wide">{TIME.format(now).toUpperCase()}</span>
      <span className="mt-0.5 text-[10.5px] text-white/85">{DAY.format(now)}</span>
    </time>
  );
}
