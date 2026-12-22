"use client";
import { useEffect } from "react";
import { NotificationBell } from "@/components/nav/NotificationBell";
import { AccountMenu } from "@/components/nav/AccountMenu";
import { acquireSocket, releaseSocket } from "@/lib/socket";
export default function Page() {
  useEffect(() => {
    Object.assign(window, { s: acquireSocket() });
    return releaseSocket;
  }, []);
  return <header className="sticky top-0 flex h-12 items-center justify-end gap-2 bg-surface px-16"><NotificationBell /><AccountMenu /></header>;
}
