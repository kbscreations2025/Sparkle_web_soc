"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Bell, Megaphone, X } from "lucide-react";
import { listMyNotifications, markNotificationsRead, type AppNotification } from "@/lib/api";
import { UpdateCard, UpdateDetail } from "@/components/nav/UpdateCard";
import { acquireSocket, releaseSocket } from "@/lib/socket";
import { useDismissable } from "@/lib/useEscapeKey";
import { useHoverMenu } from "@/lib/useHoverMenu";
import { cn } from "@/lib/utils";

/** As long as a finished job's toast (JobToasts). */
const TOAST_MS = 8000;

/** How long the list must be open to count as read: a mouse only passing over the bell clears nothing. */
const READ_AFTER_MS = 1000;

/** The last update this browser showed a toast for, so a reload doesn't show it again. */
const TOASTED_KEY = "sparkle:last-update-toast";

function lastToasted() {
  try {
    return window.localStorage.getItem(TOASTED_KEY);
  } catch {
    return null;
  }
}

/** Updates from the Sparkle team: a bell with an unread count, live over the shared socket, and a toast as each one lands. */
export function NotificationBell() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const { open, close, hover, onClick } = useHoverMenu();
  /** The update being read in full. */
  const [reading, setReading] = useState<AppNotification | null>(null);
  /** The update that just arrived. Only the latest: the rest are in the bell. */
  const [toast, setToast] = useState<AppNotification | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useDismissable(ref, open, close);

  useEffect(() => {
    let latest = 0;
    let loading = false;

    function showToast(item: AppNotification) {
      setToast(item);
      try {
        window.localStorage.setItem(TOASTED_KEY, item.id);
      } catch {
        // Storage blocked: the toast may show again after a reload.
      }
    }

    async function load() {
      const mine = ++latest;
      loading = true;
      const res = await listMyNotifications();
      if (mine !== latest) return;
      loading = false;
      // Offline: keep what's here. The socket's next connect loads again.
      if (res.status !== "success") return;
      const rows = res.notifications ?? [];
      setItems(rows);
      setUnread(res.unread ?? 0);
      const newest = rows.find((row) => !row.read);
      if (newest && newest.id !== lastToasted()) showToast(newest);
    }

    void load();
    const socket = acquireSocket();
    const onNew = (item: AppNotification) => {
      setItems((now) => [item, ...now].slice(0, 30));
      setUnread((now) => now + 1);
      showToast(item);
      // A list already on its way may have been read before this one was saved.
      if (loading) void load();
    };
    socket.on("notification:new", onNew);
    // An update sent while this tab was offline or asleep reached no socket: ask for what was missed.
    socket.on("connect", load);
    return () => {
      latest = -1;
      socket.off("notification:new", onNew);
      socket.off("connect", load);
      releaseSocket();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const markRead = useCallback(() => {
    setUnread(0);
    markNotificationsRead();
  }, []);

  useEffect(() => {
    if (!open || (!unread && !toast)) return;
    const timer = setTimeout(() => {
      // Seen in the list, so it needn't come back when the list closes.
      setToast(null);
      if (unread) markRead();
    }, READ_AFTER_MS);
    return () => clearTimeout(timer);
  }, [open, unread, toast, markRead]);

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
        {...hover}
        onClick={onClick}
        aria-expanded={open}
        aria-label={unread ? `${unread} new updates` : "Updates"}
        title="Updates"
        className="relative flex h-7 w-7 md:h-8 md:w-8 items-center justify-center rounded-full border border-gold/25 bg-surface-raised/80 text-muted transition-colors hover:text-cream"
      >
        <Bell size={14} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[9px] font-bold text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div {...hover} className="fixed inset-x-2 top-[3.25rem] z-50 max-h-80 space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-surface-raised p-1 shadow-lg md:absolute md:inset-x-auto md:right-0 md:top-full md:mt-2 md:w-[25rem]">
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
        {/* Hidden rather than removed under the open list, so its line keeps time. It goes with no fade: one still fading could take a click meant for the next. */}
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={cn("pointer-events-auto relative flex w-72 items-center gap-1 overflow-hidden rounded-lg border border-gold/30 bg-surface-raised p-2 shadow-lg shadow-black/25", open && "invisible")}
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
      </div>
      {reading && <UpdateDetail update={reading} onClose={() => setReading(null)} />}
    </div>
  );
}
