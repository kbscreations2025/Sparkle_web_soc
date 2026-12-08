import { BACKEND_URL } from "../api";

/**
 * What a visitor did on a published lookbook, sent to its owner's analytics. Called straight from
 * the visitor's browser, so the backend sees their own address and device.
 *
 * `visitorId` is a random id this browser makes once and keeps, so a repeat visit counts as the
 * same person. It is not a login and says nothing about who they are. Where storage is blocked
 * (private browsing), it lasts for the page's life only.
 */

export type TrackedEvent = { type: "view" | "click" | "zoom" | "contact"; cardId?: string; cardType?: string; label?: string };

const KEY = "sparkle-lookbook-visitor";
let memoryId: string | null = null;

function visitorId(): string {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved) return saved;
    const made = crypto.randomUUID().replace(/-/g, "");
    window.localStorage.setItem(KEY, made);
    return made;
  } catch {
    memoryId ??= crypto.randomUUID().replace(/-/g, "");
    return memoryId;
  }
}

/** Fire and forget: a failed record must never show or slow anything on the page. */
export function track(slug: string, events: TrackedEvent[]) {
  if (typeof window === "undefined" || !slug || events.length === 0) return;
  try {
    void fetch(`${BACKEND_URL}/api/public/lookbooks/${encodeURIComponent(slug)}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Still sent if the visitor taps a link that leaves the page.
      keepalive: true,
      body: JSON.stringify({ visitorId: visitorId(), referrer: document.referrer, screen: `${window.screen.width}x${window.screen.height}`, events }),
    }).catch(() => {});
  } catch {
    /* nothing to do: the page works the same */
  }
}

const words = (value: string | null | undefined, max = 80) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * A tap on the page, read off the element: contact buttons (WhatsApp, phone, email) and zoomed photos
 * have their own kinds; any other link or button is a plain click. Taps inside the photo viewer are the
 * viewer's own and aren't counted again. Returns null for a tap that isn't on anything tappable.
 */
export function eventFromTap(target: EventTarget | null): TrackedEvent | null {
  if (!(target instanceof Element) || target.closest("[role='dialog']")) return null;
  const tapped = target.closest<HTMLElement>("a, button, [role='button']");
  if (!tapped) return null;
  const card = tapped.closest<HTMLElement>("[data-card]");
  const base = { cardId: card?.id.replace(/^lb-/, ""), cardType: card?.dataset.card };
  const href = tapped instanceof HTMLAnchorElement ? tapped.href : "";
  const label = words(tapped.getAttribute("aria-label") || tapped.textContent);
  if (/^(https:\/\/wa\.me\/|tel:|mailto:)/i.test(href)) return { type: "contact", ...base, label: label || (href.startsWith("tel:") ? "Phone" : href.startsWith("mailto:") ? "Email" : "WhatsApp") };
  if (/^zoom\b/i.test(label)) return { type: "zoom", ...base, label: "Photo" };
  return { type: "click", ...base, label };
}
