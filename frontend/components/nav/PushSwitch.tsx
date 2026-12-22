"use client";

import { useEffect, useState } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { getPushState, turnPushOff, turnPushOn, type PushState } from "@/lib/push";
import { cn } from "@/lib/utils";

const HINTS: Partial<Record<PushState, string>> = {
  blocked: "Blocked. Allow notifications for this site in your browser's settings.",
  "needs-install": "On iPhone, add Sparkle to your Home Screen and open it from there first.",
};

/** The account menu's switch for system notifications on this device. */
export function PushSwitch({ userId }: { userId: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getPushState(userId).then(setState, () => setState("unsupported"));
  }, [userId]);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await (state === "on" ? turnPushOff() : turnPushOn(userId));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't change notifications.");
    }
    setState(await getPushState(userId));
    setBusy(false);
  }

  if (!state || state === "unsupported") return null;
  const on = state === "on";
  const hint = error || HINTS[state];
  return (
    <div className="border-t border-white/5">
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={on}
        onClick={toggle}
        disabled={busy || Boolean(HINTS[state])}
        title="Pop-ups on this device when there's an update, even with Sparkle closed"
        className="flex w-full items-center gap-2 px-2.5 py-2 text-[11px] text-muted transition-colors enabled:hover:bg-white/[0.07] enabled:hover:text-cream"
      >
        <BellRing size={13} className="shrink-0" />
        <span className="flex-1 text-left">Notifications</span>
        {busy ? (
          <Loader2 size={13} className="animate-spin" />
        ) : (
          <span aria-hidden className={cn("relative h-3.5 w-6 rounded-full transition-colors", on ? "bg-gold" : "bg-white/15")}>
            <span className={cn("absolute left-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow transition-transform", on && "translate-x-2.5")} />
          </span>
        )}
      </button>
      {hint && <p role="status" className={cn("px-2.5 pb-2 text-[10px] leading-snug", error ? "text-error" : "text-faint")}>{hint}</p>}
    </div>
  );
}
