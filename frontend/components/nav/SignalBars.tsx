"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { HoverInfo } from "@/components/ui/HoverInfo";
import { BACKEND_URL } from "@/lib/api";
import { useConnectionState } from "@/lib/connection";
import { timeoutSignal } from "@/lib/session-check";
import { cn } from "@/lib/utils";

const PING_EVERY_MS = 15_000;
const PING_TIMEOUT_MS = 5_000;
/** The last minute, which is what "unstable" is judged on. */
const KEEP = 4;

/** What recent round trips say, newest last; null is one that got no answer. The live server alone takes about 0.3 s from India. */
function read(pings: (number | null)[]) {
  const last = pings[pings.length - 1];
  const answered = pings.filter((ms) => ms !== null);
  if (last === null || last >= 1500) {
    return { bars: 1, tone: "bg-red-500", text: "Weak connection. Uploads may be slow or fail, so stay on this page until your run starts." };
  }
  if (answered.length < pings.length || Math.max(...answered) - Math.min(...answered) > 800) {
    return { bars: 2, tone: "bg-amber-500", text: "Unstable connection. It has been going up and down in the last minute." };
  }
  if (last >= 700) return { bars: 3, tone: "bg-amber-500", text: "Fair connection. Things may take a little longer." };
  return { bars: 4, tone: "bg-emerald-600", text: "Good connection." };
}

/**
 * How well this device reaches Sparkle, as signal bars in the header — on a
 * phone, small in the bottom right corner instead: only to be seen, taps pass through.
 * Timed with a small request rather than read from the browser: Safari doesn't
 * say, and on every browser this is the link that matters.
 */
export function SignalBars() {
  const state = useConnectionState();
  const [pings, setPings] = useState<(number | null)[]>([]);

  useEffect(() => {
    let stopped = false;
    let busy = false;
    async function ping() {
      if (busy || document.hidden) return;
      busy = true;
      const started = performance.now();
      const answered = await fetch(`${BACKEND_URL}/health`, { cache: "no-store", signal: timeoutSignal(PING_TIMEOUT_MS) }).then((res) => res.ok, () => false);
      const took = performance.now() - started;
      busy = false;
      // A tab put away mid-request is paused, which says nothing about the network.
      if (!stopped && !document.hidden) setPings((now) => [...now, answered ? took : null].slice(-KEEP));
    }
    // After the page's own first requests, so it neither delays them nor times the connection being set up.
    const first = setTimeout(ping, 3000);
    const timer = setInterval(ping, PING_EVERY_MS);
    document.addEventListener("visibilitychange", ping);
    window.addEventListener("online", ping);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ping);
      window.removeEventListener("online", ping);
    };
  }, []);

  const { bars, tone, text } =
    state === "offline"
      ? { bars: 0, tone: "", text: "You're offline." }
      : state === "unreachable"
        ? { bars: 0, tone: "", text: "Can't reach Sparkle right now. Retrying." }
        : pings.length
          ? read(pings)
          : { bars: 0, tone: "", text: "Checking your connection…" };

  const icon = (
    <span className="flex h-3.5 items-end gap-[2px]">
      {[4, 7, 10, 14].map((height, i) => (
        <span key={height} style={{ height }} className={cn("w-[3px] rounded-sm transition-colors", i < bars ? tone : "bg-black/15")} />
      ))}
    </span>
  );

  return (
    <>
      <HoverInfo text={text} className="p-1 max-md:hidden" icon={icon} />
      {/* In the body: the header's blur would pin a fixed child to the header. After the first ping, so never on the server. */}
      {pings.length > 0 &&
        createPortal(
          <span role="img" aria-label={text} className="pointer-events-none fixed bottom-2 right-4 z-30 origin-bottom-right scale-75 md:hidden">
            {icon}
          </span>,
          document.body
        )}
    </>
  );
}
