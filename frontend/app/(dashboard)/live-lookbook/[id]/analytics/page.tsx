"use client";

import { Loader2 } from "lucide-react";
import { AnalyticsView } from "@/components/lookbook/AnalyticsView";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { publicUrl } from "@/lib/lookbook/slug";
import { LookbookNotOpened, useOpenLookbook } from "../openLookbook";

/** Who opened a lookbook and what they did: its own page, reached from the lookbooks list and the builder's top bar. */
export default function LookbookAnalyticsPage() {
  const { id, allowed, load } = useOpenLookbook();

  if (!allowed) return <ToolAccessNotice tool="Live Lookbook" />;

  if (load.state === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-muted">
        <Loader2 size={16} className="animate-spin" /> Opening the analytics…
      </div>
    );
  }

  if (load.state === "failed") return <LookbookNotOpened message={load.message} />;

  const { title, status, slug } = load.lookbook;
  return <AnalyticsView id={id} title={title} publicUrl={status === "published" && slug ? publicUrl(slug) : null} />;
}
