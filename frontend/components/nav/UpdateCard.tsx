"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ChevronRight, Megaphone, X, ZoomIn } from "lucide-react";
import { Modal } from "@/components/admin/Modal";
import { Lightbox } from "@/components/studio/Lightbox";
import type { AppNotification } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";
import { UPDATE_PAGES, type UpdatePage } from "@/lib/updatePages";
import { UPDATE_TEMPLATES } from "@/lib/updateTemplates";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { RICH_TEXT_CLASS, cleanHtml } from "@/lib/richText";
import { cn } from "@/lib/utils";

type Update = Pick<AppNotification, "title" | "body" | "html" | "pages" | "images" | "createdAt">;

/** The pages an update is about. One sent before updates carried pages gets them from the template it was made from. */
function pagesOf(update: Update) {
  const hrefs: readonly string[] = update.pages?.length ? update.pages : (UPDATE_TEMPLATES.find((template) => template.title === update.title)?.pages ?? []);
  return UPDATE_PAGES.filter((page) => hrefs.includes(page.href));
}

/** Today's updates show the time, older ones the day. */
function shortWhen(iso: string) {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function UpdateBadge({ small }: { small?: boolean }) {
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold", small ? "h-7 w-7" : "h-10 w-10")}>
      <Megaphone size={small ? 13 : 18} />
    </span>
  );
}

/** One update in a line: the bell's list, and the preview in "Send an update". */
export function UpdateCard({ update, onOpen, disabled }: { update: Update; onOpen: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={disabled}
      className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-surface px-2 py-1.5 text-left transition-colors enabled:hover:border-gold/40 enabled:hover:bg-gold/[0.06] disabled:opacity-60"
    >
      <UpdateBadge small />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[11px] font-semibold leading-tight text-cream">{update.title}</span>
        <span className="mt-0.5 block truncate text-[10px] leading-tight text-muted">{update.body}</span>
      </span>
      <span className="shrink-0 text-[9px] text-muted">{shortWhen(update.createdAt)}</span>
      <ChevronRight size={13} aria-hidden className="shrink-0 text-gold" />
    </button>
  );
}

/** One changed page: its picture and name, and a way there for whoever may open it. */
function PageCard({ page, layout, onOpen }: { page: UpdatePage; layout: "wide" | "tile" | "row"; onOpen: () => void }) {
  const { user } = useAuth();
  // A super admin only has the console: the tools would bounce them back and lose their draft.
  const canOpen = !user?.isSuperAdmin && can(user, page.permission);
  const card = (
    <>
      {page.image && (
        <span className={cn("relative block overflow-hidden", layout === "wide" ? "h-44" : layout === "tile" ? "h-28" : "h-20 w-32 shrink-0")}>
          <Image src={page.image} alt="" fill sizes="32rem" className="object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
        </span>
      )}
      <span className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2">
        <span className="min-w-0 flex-1 text-xs font-semibold text-cream">{page.label}</span>
        {canOpen && (
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-gold">
            Open <ArrowRight size={12} aria-hidden />
          </span>
        )}
      </span>
    </>
  );
  const box = cn("group overflow-hidden rounded-xl border border-white/10 bg-surface", layout === "row" ? "flex" : "block");
  return canOpen ? (
    <Link href={page.href} onClick={onOpen} className={cn(box, "transition-colors hover:border-gold/40")}>
      {card}
    </Link>
  ) : (
    <div className={box}>{card}</div>
  );
}

/** The whole update, opened from its card: where it changed, then what's new. */
export function UpdateDetail({ update, onClose }: { update: Update; onClose: () => void }) {
  /** The screenshot opened full screen. */
  const [zoomed, setZoomed] = useState<string | null>(null);
  // Escape closes the screenshot first, then the update.
  useEscapeKey(onClose, !zoomed);
  const pages = pagesOf(update);
  const images = update.images ?? [];
  return (
    <Modal onClose={onClose} className={images.length ? "max-w-2xl" : undefined}>
      <div role="dialog" aria-modal="true" aria-label={update.title}>
        <div className="flex items-start gap-3 border-b border-white/10 px-5 py-4">
          <UpdateBadge />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-sm font-semibold text-cream">{update.title}</h2>
            <p className="mt-0.5 text-[11px] text-muted">
              {new Date(update.createdAt).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" })}
            </p>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Close" className="rounded-md p-1 text-muted outline-none focus-visible:ring-1 focus-visible:ring-gold/50 hover:bg-white/[0.07] hover:text-cream">
            <X size={16} />
          </button>
        </div>
        <div className="space-y-4 px-5 py-5">
          {pages.length > 0 && (
            <div className={cn("grid gap-3", pages.length > 1 && "sm:grid-cols-2")}>
              {pages.map((page) => (
                <PageCard key={page.href} page={page} layout={images.length ? "row" : pages.length === 1 ? "wide" : "tile"} onOpen={onClose} />
              ))}
            </div>
          )}
          {/* flow-root keeps a picture taller than the text inside the window. */}
          <section className="flow-root">
            {/* Floated, so the text sits beside the pictures and takes the full width once it is past them. */}
            {images.length > 0 && (
              <div className={cn("mb-3 grid gap-2 sm:float-right sm:ml-5", images.length > 1 ? "grid-cols-2 sm:w-80" : "sm:w-64")}>
                {images.map((src, index) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setZoomed(src)}
                    title="See the whole picture"
                    className={cn(
                      "group relative cursor-zoom-in overflow-hidden rounded-xl border border-white/10 bg-surface transition-colors hover:border-gold/40 odd:last:col-span-full",
                      images.length > 1 ? "h-28" : "h-44"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- its size isn't known ahead */}
                    <img src={src} alt={`Screenshot ${index + 1} of what changed`} className="h-full w-full object-cover object-left-top" />
                    {/* The card crops to its size, so say there is more to see. */}
                    <span aria-hidden className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white transition-colors group-hover:bg-gold">
                      <ZoomIn size={12} />
                    </span>
                  </button>
                ))}
              </div>
            )}
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gold">What&apos;s new</h3>
            {update.html ? (
              <div className={cn("mt-1.5", RICH_TEXT_CLASS)} dangerouslySetInnerHTML={{ __html: cleanHtml(update.html) }} />
            ) : (
              <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-cream">{update.body}</p>
            )}
          </section>
        </div>
      </div>
      <Lightbox src={zoomed} onClose={() => setZoomed(null)} />
    </Modal>
  );
}
