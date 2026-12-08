"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Eye, Globe, Loader2, Maximize2, Monitor, Palette, Play, Redo2, Share2, SlidersHorizontal, Smartphone, Tablet, Undo2 } from "lucide-react";
import { LookbookBuilder } from "@/components/lookbook/builder/LookbookBuilder";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { fetchLookbook, type Lookbook } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { LOOKBOOK_PERMISSION } from "@/lib/lookbook/access";
import { can } from "@/lib/permissions";

/**
 * The builder's fixed frame, shown the moment the page opens while the lookbook itself loads: the top
 * bar, the card rail on the left and the Card / Page / Share tabs on the right are the same on every
 * lookbook, so they need no data. Sizes match LookbookBuilder's, so nothing moves when it arrives.
 */
function BuilderFrame() {
  const icon = "flex h-6 w-6 items-center justify-center rounded-md text-faint opacity-60";
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true" aria-label="Opening the lookbook">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-white/[0.06] bg-surface px-2 py-0.5 md:px-3">
        <Link href="/live-lookbook" title="All lookbooks" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-white/[0.05] hover:text-cream">
          <ArrowLeft size={16} />
        </Link>
        <Loader2 size={14} className="shrink-0 animate-spin text-faint" />
        <span className="h-3 w-28 animate-pulse rounded bg-white/[0.08]" />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <span className={icon}><Undo2 size={15} /></span>
          <span className={icon}><Redo2 size={15} /></span>
          <span className="mx-1 hidden h-5 w-px bg-white/[0.08] sm:block" />
          <div className="hidden items-center rounded-lg border border-white/[0.08] p-0.5 sm:flex">
            <span className={icon}><Monitor size={15} /></span>
            <span className={icon}><Tablet size={15} /></span>
            <span className={icon}><Smartphone size={15} /></span>
          </div>
          <span className={icon}><Eye size={15} /></span>
          <span className={icon}><Maximize2 size={14} /></span>
          <span className={icon}><Play size={14} /></span>
          <span className="ml-1 flex h-6 items-center gap-1.5 rounded-lg bg-gold px-2.5 text-[11px] font-semibold text-black opacity-50">
            <Globe size={14} /> Publish
          </span>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-12 shrink-0 flex-col items-center gap-3 border-r border-white/[0.06] bg-surface py-3 lg:flex">
          {[0, 1, 2, 3, 4].map((n) => (
            <span key={n} className="h-8 w-8 animate-pulse rounded-md bg-white/[0.07]" />
          ))}
        </aside>
        <div className="min-w-0 flex-1 bg-void/40 p-3">
          <div className="h-full animate-pulse rounded-lg bg-white/[0.04]" />
        </div>
        <aside className="hidden w-12 shrink-0 flex-col items-center gap-4 border-l border-white/[0.06] bg-surface py-3 lg:flex">
          {[
            { label: "Card", Icon: SlidersHorizontal },
            { label: "Page", Icon: Palette },
            { label: "Share", Icon: Share2 },
          ].map(({ label, Icon }) => (
            <span key={label} className="flex flex-col items-center gap-0.5 text-[10px] text-faint">
              <Icon size={15} />
              {label}
            </span>
          ))}
        </aside>
      </div>
    </div>
  );
}

type Load ={ state: "loading" } | { state: "ready"; lookbook: Lookbook } | { state: "failed"; message: string };

export default function LookbookBuilderPage() {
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

  if (!allowed) return <ToolAccessNotice tool="Live Lookbook" />;

  if (load.state === "loading") return <BuilderFrame />;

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

  // Keyed on the lookbook, so opening another starts a fresh editor with its own history.
  return <LookbookBuilder key={load.lookbook.id} initial={load.lookbook} />;
}
