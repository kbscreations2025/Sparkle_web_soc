"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BACKEND_URL } from "@/lib/api";
import { normalizeDesign } from "@/lib/lookbook/defaults";
import type { LookbookDesign } from "@/lib/lookbook/types";
import { PublicLookbook } from "./PublicLookbook";

/**
 * A lookbook with a PIN. Nothing of the page is in the HTML: the visitor's own
 * browser asks for it with the PIN, so the backend counts wrong guesses
 * against them rather than against this server. A right PIN is kept for the
 * tab, so a reload doesn't ask again.
 */
export function PinGate({ slug }: { slug: string }) {
  const key = `sparkle-lookbook-pin:${slug}`;
  const [design, setDesign] = useState<LookbookDesign | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open(value: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${BACKEND_URL}/api/public/lookbooks/${encodeURIComponent(slug)}/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: value }),
      });
      const body = await response.json();
      if (body.status === "success") {
        remember(key, value);
        setDesign(normalizeDesign(body.lookbook.design));
        return;
      }
      if (body.code === "wrong_pin") {
        remember(key, null);
        setPin("");
      }
      setError(body.message || "Something went wrong. Try again in a moment.");
    } catch {
      setError("Couldn't open the page. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const kept = recall(key);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the browser after mount
    if (kept) void open(kept);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page
  }, [key]);

  if (design) return <PublicLookbook design={design} slug={slug} />;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pin.length >= 4 && !busy) void open(pin);
  }

  return (
    <main
      className="flex min-h-svh w-full flex-1 flex-col items-center justify-center px-6 text-center"
      style={{ background: "#F7F4EF", color: "#2A2620", fontFamily: "var(--font-inter), system-ui, sans-serif" }}
    >
      <form onSubmit={submit} className="flex w-full max-w-xs flex-col items-center gap-4">
        <h1 className="text-[19px] font-semibold tracking-tight">This lookbook is private</h1>
        <label htmlFor="lookbook-pin" className="text-[14px] leading-relaxed" style={{ color: "#6B6358" }}>
          Enter the PIN you were given to open it.
        </label>
        <input
          id="lookbook-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={8}
          value={pin}
          onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
          aria-invalid={Boolean(error)}
          aria-describedby="lookbook-pin-error"
          className="h-12 w-full rounded-xl border text-center text-[20px] tracking-[0.4em] outline-none focus:border-[#B59A63]"
          style={{ background: "#FFFFFF", borderColor: error ? "#B4483A" : "#DDD5C7", color: "#2A2620" }}
        />
        <button
          type="submit"
          disabled={busy || pin.length < 4}
          className="h-11 w-full rounded-xl text-[14px] font-semibold disabled:opacity-50"
          style={{ background: "#2A2620", color: "#F7F4EF" }}
        >
          {busy ? "Opening…" : "Open"}
        </button>
        <p id="lookbook-pin-error" role="alert" className="min-h-5 text-[13px]" style={{ color: "#B4483A" }}>
          {error}
        </p>
      </form>
    </main>
  );
}

/* Storage can be blocked (private browsing): then a reload simply asks again. */
function remember(key: string, pin: string | null) {
  try {
    if (pin) window.sessionStorage.setItem(key, pin);
    else window.sessionStorage.removeItem(key);
  } catch {}
}
function recall(key: string) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
