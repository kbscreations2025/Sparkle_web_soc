"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Megaphone, X } from "lucide-react";
import { listMyNotifications, markNotificationsRead, type AppNotification } from "@/lib/api";
import { UpdateCard, UpdateDetail } from "@/components/nav/UpdateCard";
import { acquireSocket, releaseSocket } from "@/lib/socket";
import { useDismissable } from "@/lib/useEscapeKey";

/** As long as a finished job's toast (JobToasts). */
const TOAST_MS = 8000;

/** Updates from the Sparkle team: a bell with an unread count, live over the shared socket, and a toast as each one lands. */
export function NotificationBell() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  /** The update being read in full. */
  const [reading, setReading] = useState<AppNotification | null>(null);
  /** The update that just arrived. Only the latest: the rest are in the bell. */
  const [toast, setToast] = useState<AppNotification | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    // One that came in while the list was open was already seen there.
    setToast(null);
  }, []);
  useDismissable(ref, open, close);

  useEffect(() => {
    listMyNotifications().then((res) => {
      setItems(res.notifications ?? []);
      setUnread(res.unread ?? 0);
    });
    const socket = acquireSocket();
    const onNew = (item: AppNotification) => {
      setItems((now) => [item, ...now].slice(0, 30));
      setUnread((now) => now + 1);
      setToast(item);
    };
    socket.on("notification:new", onNew);
    return () => {
      socket.off("notification:new", onNew);
      releaseSocket();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  function markRead() {
    setUnread(0);
    markNotificationsRead();
  }

  function toggle() {
    setOpen((value) => !value);
    setToast(null);
    if (!open && unread > 0) markRead();
  }

  function openToast(item: AppNotification) {
    setReading(item);
    setToast(null);
    // With others still unread the number stays: marking read covers all of them.
    if (unread === 1) markRead();
  }

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={toggle}
        aria-label={unread ? `${unread} new updates` : "Updates"}
        title="Updates"
        className="relative flex h-8 w-8 items-center justify-center rounded-full border border-gold/25 bg-surface-raised/80 text-muted transition-colors hover:text-cream"
      >
        <Bell size={14} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[9px] font-bold text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-2 top-[3.25rem] z-50 max-h-80 space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-surface-raised p-1 shadow-lg md:absolute md:inset-x-auto md:right-0 md:top-full md:mt-2 md:w-[25rem]">
          {items.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-faint">No updates yet.</p>
          ) : (
            items.map((item) => (
              <UpdateCard
                key={item.id}
                update={item}
                onOpen={() => {
                  setReading(item);
                  close();
                }}
              />
            ))
          )}
        </div>
      )}
      <div role="status" className="pointer-events-none fixed right-2 top-[3.25rem] z-50 md:absolute md:right-0 md:top-full md:mt-2">
        <AnimatePresence>
          {toast && !open && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto relative flex w-72 items-center overflow-hidden gap-1 rounded-lg border border-gold/30 bg-surface-raised p-2 shadow-lg shadow-black/25"
            >
              <button type="button" onClick={() => openToast(toast)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left">
                <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-gold/15 text-gold">
                  <Megaphone size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[11px] font-semibold leading-tight text-cream">{toast.title}</span>
                  <span className="mt-0.5 block truncate text-[10px] text-muted">{toast.body}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.07] hover:text-cream"
              >
                <X size={12} />
              </button>
              {/* Runs out as the toast is about to go. */}
              <motion.span
                aria-hidden
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: TOAST_MS / 1000, ease: "linear" }}
                className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-gold"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {reading && <UpdateDetail update={reading} onClose={() => setReading(null)} />}
    </div>
  );
}
