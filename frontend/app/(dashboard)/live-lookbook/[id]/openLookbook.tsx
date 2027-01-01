"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { fetchLookbook, type Lookbook } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { LOOKBOOK_PERMISSION } from "@/lib/lookbook/access";
import { can } from "@/lib/permissions";

type Load = { state: "loading" } | { state: "ready"; lookbook: Lookbook } | { state: "failed"; message: string };

/** The lookbook named in the address, for its builder and its analytics page. Fetched only for someone allowed to see it. */
export function useOpenLookbook() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const allowed = can(user, LOOKBOOK_PERMISSION);
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    fetchLookbook(id).then((result) => {
      if (!live) return;
      if (result.status === "success" && result.lookbook) setLoad({ state: "ready", lookbook: result.lookbook });
      else setLoad({ state: "failed", message: result.code === "not_found" ? "This lookbook doesn't exist, or it isn't yours." : result.message || "Couldn't open this lookbook." });
    });
    return () => {
      live = false;
    };
  }, [id, allowed]);

  return { id, allowed, load };
}

/** What either page shows instead of itself when the lookbook can't be opened. */
export function LookbookNotOpened({ message }: { message: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-[14px] text-cream">{message}</p>
      <Link href="/live-lookbook" className="flex items-center gap-1.5 text-[13px] font-medium text-gold hover:underline">
        <ArrowLeft size={14} /> All lookbooks
      </Link>
    </div>
  );
}
