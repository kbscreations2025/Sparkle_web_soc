"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { AnalyticsView } from "@/components/lookbook/AnalyticsView";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { fetchLookbook } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { LOOKBOOK_PERMISSION } from "@/lib/lookbook/access";
import { publicUrl } from "@/lib/lookbook/slug";
import { can } from "@/lib/permissions";

type Load = { state: "loading" } | { state: "ready"; title: string; url: string | null } | { state: "failed"; message: string };

/** Who opened a lookbook and what they did: its own page, reached from the lookbooks list and the builder's top bar. */
export default function LookbookAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const allowed = can(user, LOOKBOOK_PERMISSION);
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    fetchLookbook(id).then((result) => {
      if (!live) return;
      const lookbook = result.lookbook;
      if (result.status === "success" && lookbook) {
        setLoad({ state: "ready", title: lookbook.title, url: lookbook.status === "published" && lookbook.slug ? publicUrl(lookbook.slug) : null });
      } else {
        setLoad({ state: "failed", message: result.code === "not_found" ? "This lookbook doesn't exist, or it isn't yours." : result.message || "Couldn't open this lookbook." });
      }
    });
    return () => {
      live = false;
    };
  }, [id, allowed]);

  if (!allowed) return <ToolAccessNotice tool="Live Lookbook" />;

  if (load.state === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-muted">
        <Loader2 size={16} className="animate-spin" /> Opening the analytics…
      </div>
    );
  }

  if (load.state === "failed") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-[14px] text-cream">{load.message}</p>
        <Link href="/live-lookbook" className="flex items-center gap-1.5 text-[13px] font-medium text-gold hover:underline">
          <ArrowLeft size={14} /> All lookbooks
        </Link>
      </div>
    );
  }

  return <AnalyticsView id={id} title={load.title} publicUrl={load.url} />;
}
