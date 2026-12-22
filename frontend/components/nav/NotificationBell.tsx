"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { listMyNotifications, markNotificationsRead, type AppNotification } from "@/lib/api";
import { UpdateCard, UpdateDetail } from "@/components/nav/UpdateCard";
import { acquireSocket, releaseSocket } from "@/lib/socket";
import { useDismissable } from "@/lib/useEscapeKey";

/** Updates from the Sparkle team: a bell with an unread count, live over the shared socket. */
export function NotificationBell() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  /** The update being read in full. */
  const [reading, setReading] = useState<AppNotification | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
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
    };
    socket.on("notification:new", onNew);
    return () => {
      socket.off("notification:new", onNew);
      releaseSocket();
    };
  }, []);

  function toggle() {
    setOpen((value) => !value);
    if (!open && unread > 0) {
      setUnread(0);
      markNotificationsRead();
    }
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
      {reading && <UpdateDetail update={reading} onClose={() => setReading(null)} />}
    </div>
  );
}
