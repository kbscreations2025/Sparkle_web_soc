"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, Copy, ExternalLink, Eye, Globe, LayoutTemplate, Link2, Pencil, Plus, Sparkles, Trash2, Undo2, UserRound, Users, X } from "lucide-react";
import { HistorySearch, MemberFilter } from "../history/HistoryFilters";
import { Breadcrumbs } from "@/components/nav/Breadcrumbs";
import { BLANK_START, CreateLookbookDialog, type LookbookStart } from "@/components/lookbook/CreateLookbookDialog";
import { LookbookRenderer } from "@/components/lookbook/LookbookRenderer";
import { SaveAsTemplateDialog, TemplateTile } from "@/components/lookbook/TemplateTile";
import { WhatsAppIcon } from "@/components/lookbook/WhatsAppIcon";
import { ConfirmDialog } from "@/components/studio/ConfirmDialog";
import { TILE_PILL, TILE_PILL_BUTTON, TileActionsMenu } from "@/components/studio/TileActionsMenu";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import {
  deleteLookbook,
  deleteLookbookTemplate,
  duplicateLookbook,
  fetchLookbookPreview,
  listLookbooks,
  listLookbookTemplates,
  publishLookbook,
  unpublishLookbook,
  type LookbookSummary,
  type LookbookTemplate,
} from "@/lib/api";
import { normalizeDesign } from "@/lib/lookbook/defaults";
import { whatsappShareHref } from "@/lib/lookbook/media";
import type { LookbookDesign } from "@/lib/lookbook/types";
import { useAuth } from "@/lib/auth-context";
import { LOOKBOOK_PERMISSION } from "@/lib/lookbook/access";
import { isLookbookExpired, publicUrl } from "@/lib/lookbook/slug";
import { can } from "@/lib/permissions";
import { usePageActions, usePageToolbar } from "@/lib/page-toolbar-context";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { cn, dimWhile } from "@/lib/utils";
import { refreshPublicLookbooks } from "./actions";

/**
 * A dense grid like History's, a step bigger (asked for): two to a row on a phone, three on a
 * tablet, five on a laptop, six only on a very wide screen, 10px apart.
 */
const GRID = "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6";

/**
 * Frosted white over a tile's photo: the status chip and the controls. Fixed colours, not the
 * theme's white and black, which this app turns into its own greys.
 */
const LIGHT_CHIP =
  "rounded-full border border-[rgba(0,0,0,0.06)] bg-[rgba(255,255,255,0.92)] text-[#1C1006] shadow-[0_1px_4px_rgba(0,0,0,0.12)] backdrop-blur";
const LIGHT_HOVER = "hover:bg-[rgba(0,0,0,0.06)]";

/** A new lookbook that starts as a copy of an admin's template: its words and look, with empty picture slots. */
function templateStart(template: LookbookTemplate): LookbookStart {
  return {
    describe: `Starts from the "${template.name}" template; add your own photos.`,
    fallbackTitle: template.name,
    build: () => normalizeDesign(template.design),
  };
}

/**
 * Live Lookbook's home: start a new lookbook, or reopen one.
 */
export default function LiveLookbookPage() {
  const { user } = useAuth();
  const allowed = can(user, LOOKBOOK_PERMISSION);
  const [lookbooks, setLookbooks] = useState<LookbookSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** Whether the person may read colleagues' results, and whether they're looking at them now. */
  const [canReadTeam, setCanReadTeam] = useState(false);
  const [team, setTeam] = useState(false);
  /** Whose list is on screen: after a switch, the last one stays, dimmed, until the other arrives. */
  const [shownTeam, setShownTeam] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  /** Narrows the list by title, link name or owner, in the browser: it is already all here. */
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState<LookbookStart | null>(null);
  const [templates, setTemplates] = useState<LookbookTemplate[]>([]);
  const [savingAs, setSavingAs] = useState<LookbookSummary | null>(null);
  const [removing, setRemoving] = useState<LookbookTemplate | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  /** A colleague's lookbook open read-only, drafts included. */
  const [previewing, setPreviewing] = useState<LookbookSummary | null>(null);
  // The role is only a label here; the server checks it again on every template write.
  const isAdmin = Boolean(user?.isSuperAdmin || user?.role === "admin");

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    listLookbooks(team).then((result) => {
      if (!live) return;
      setShownTeam(team);
      if (result.status === "success" && result.lookbooks) {
        setFailed(false);
        setLookbooks(result.lookbooks);
        // Learned from the server: only someone holding "result.read.others" is offered the team view.
        if (typeof result.canReadTeam === "boolean") setCanReadTeam(result.canReadTeam);
      } else setFailed(true);
    });
    listLookbookTemplates().then((result) => {
      if (live && result.status === "success" && result.templates) setTemplates(result.templates);
    });
    return () => {
      live = false;
    };
  }, [allowed, team]);

  // Team view: colleagues' lookbooks within the person's data scope, narrowed by the member filter.
  const me = user?.name ?? "";
  const colleagues = [...new Set((lookbooks ?? []).filter((lb) => lb.mine === false).map((lb) => lb.ownerName || "").filter(Boolean))].sort();
  const needle = search.toLowerCase();
  const shown = (lookbooks ?? []).filter((lb) => {
    if (needle && ![lb.title, lb.slug, lb.ownerName].some((text) => text?.toLowerCase().includes(needle))) return false;
    if (!team || members.length === 0) return true;
    return members.includes(lb.mine === false ? lb.ownerName ?? "" : me);
  });

  // The list's name and its controls live in the app's main header, not in a row of their own:
  // the name ends the breadcrumb, the member filter and Mine / Team sit beside the credits.
  const listName = team ? "Team lookbooks" : "Your lookbooks";
  usePageToolbar(allowed ? <Breadcrumbs extra={[{ label: listName }]} /> : null);
  usePageActions(
    allowed ? (
      <div className="flex items-center gap-1.5 md:gap-2">
        {/* From `sm` up; a phone's header has no room beside the credits. */}
        <div className="hidden sm:block">
          <HistorySearch value={search} onChange={setSearch} compact placeholder="Search lookbooks…" label="Search by title, link or owner" />
        </div>
        {canReadTeam && team && <MemberFilter members={colleagues} selected={members} onChange={setMembers} compact self={me || undefined} />}
        {canReadTeam && <div role="group" aria-label="Whose lookbooks" className="flex h-7 items-center gap-0.5 rounded-full border border-white/10 bg-surface-raised p-0.5 md:h-8">
          {([[false, "Mine", UserRound], [true, "Team", Users]] as const).map(([value, label, Icon]) => (
            <button
              key={label}
              type="button"
              aria-pressed={team === value}
              aria-label={label}
              title={label}
              onClick={() => {
                setTeam(value);
                setMembers([]);
              }}
              className={cn(
                "flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors sm:px-2.5 md:h-7",
                team === value ? "bg-gold text-black" : "text-muted hover:text-cream"
              )}
            >
              <Icon size={12} />
              {/* Icons only on a phone, where the header is short of room. */}
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>}
      </div>
    ) : null
  );

  async function removeTemplate() {
    if (!removing) return;
    setRemoveBusy(true);
    const result = await deleteLookbookTemplate(removing.id);
    setRemoveBusy(false);
    if (result.status === "success") setTemplates((list) => list.filter((entry) => entry.id !== removing.id));
    setRemoving(null);
  }

  if (!allowed) return <ToolAccessNotice tool="Live Lookbook" />;

  return (
    // Laid out like History: the full width, two / four / six to a row, so a page shows many at once.
    <div className="flex-1 overflow-y-auto p-3 max-md:px-4 lg:p-4">
      <div className="space-y-6">
        <section className="space-y-3">
          <h1 className="sr-only">{listName}</h1>
          <ul className={cn(GRID, dimWhile(shownTeam !== team))} aria-busy={shownTeam !== team}>
            {/* First: a clean slate to design from, nothing to undo. One cell, like the rest. */}
            <li>
              <button
                type="button"
                onClick={() => setCreating(BLANK_START)}
                title="Start fresh with a clean page, and add the cards you want, your way."
                className="group flex h-full min-h-[8rem] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-gold/45 bg-surface-raised px-3 text-center transition-all duration-200 hover:-translate-y-0.5 hover:border-gold/70 hover:shadow-[0_14px_36px_-20px_rgba(60,40,10,0.45)]"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 bg-gold/10 text-gold transition-transform group-hover:scale-105">
                  <Plus size={18} strokeWidth={1.6} />
                </span>
                <span className="text-[13px] font-semibold text-cream">New lookbook</span>
              </button>
            </li>
            {shown.map((lookbook) => (
              <LookbookTile
                key={lookbook.id}
                lookbook={lookbook}
                // The same rule the server applies: an organization admin may take down a colleague's page.
                canUnpublishTheirs={user?.role === "admin"}
                onPreview={() => setPreviewing(lookbook)}
                onSaveAsTemplate={isAdmin ? () => setSavingAs(lookbook) : undefined}
                onDuplicated={(copy) => setLookbooks((list) => (list ? [copy, ...list] : [copy]))}
                onDeleted={() => setLookbooks((list) => list?.filter((entry) => entry.id !== lookbook.id) ?? null)}
                onChanged={(next) => setLookbooks((list) => list?.map((entry) => (entry.id === next.id ? { ...entry, ...next } : entry)) ?? null)}
              />
            ))}
          </ul>
          {needle && lookbooks && shown.length === 0 && <p className="text-[13px] text-muted">No lookbooks match &ldquo;{search}&rdquo;.</p>}
          {failed && <p className="text-[13px] text-red-400">Couldn&apos;t load your lookbooks. Refresh to try again.</p>}
        </section>

        {templates.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Templates</h2>
            <ul className={GRID}>
              {templates.map((template) => (
                <TemplateTile
                  key={template.id}
                  template={template}
                  onUse={() => setCreating(templateStart(template))}
                  onDelete={isAdmin ? () => setRemoving(template) : undefined}
                />
              ))}
            </ul>
          </section>
        )}
      </div>

      {creating && <CreateLookbookDialog start={creating} onClose={() => setCreating(null)} />}
      {previewing && <LookbookPreview lookbook={previewing} onClose={() => setPreviewing(null)} />}
      {savingAs && (
        <SaveAsTemplateDialog
          lookbookId={savingAs.id}
          defaultName={savingAs.title}
          onClose={() => setSavingAs(null)}
          onSaved={(template) => setTemplates((list) => [template, ...list])}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        title="Delete this template?"
        message={
          <>
            <strong>{removing?.name}</strong> will no longer be offered to your team. Lookbooks already made from it are not affected.
          </>
        }
        busy={removeBusy}
        onConfirm={() => void removeTemplate()}
        onCancel={() => setRemoving(null)}
      />

    </div>
  );
}

function LookbookTile({
  lookbook,
  canUnpublishTheirs,
  onPreview,
  onSaveAsTemplate,
  onDuplicated,
  onDeleted,
  onChanged,
}: {
  lookbook: LookbookSummary;
  /** Whether this person may take a colleague's page down (an organization admin). */
  canUnpublishTheirs: boolean;
  /** Opens a colleague's lookbook read-only — how a draft, which has no public page, is seen. */
  onPreview: () => void;
  /** Given to admins only. */
  onSaveAsTemplate?: () => void;
  onDuplicated: (copy: LookbookSummary) => void;
  onDeleted: () => void;
  /** The lookbook after a publish or unpublish, to show in its place. */
  onChanged: (next: LookbookSummary) => void;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  /** The "take this page down?" question is up. */
  const [askUnpublish, setAskUnpublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [working, setWorking] = useState<"publish" | "unpublish" | null>(null);
  const [problem, setProblem] = useState("");

  const live = lookbook.status === "published";
  const url = lookbook.slug ? publicUrl(lookbook.slug) : "";
  const updatedAt = new Date(lookbook.updatedAt);
  // "Dec 8"; the year only once it isn't this one.
  const updated = updatedAt.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(updatedAt.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* the link is shown in the builder to copy by hand */
    }
  }

  /** Publish, update or unpublish, right from the list. The public page's cache is cleared at once. */
  async function setLive(publish: boolean) {
    setProblem("");
    setWorking(publish ? "publish" : "unpublish");
    const result = publish ? await publishLookbook(lookbook.id) : await unpublishLookbook(lookbook.id);
    setWorking(null);
    if (result.status !== "success" || !result.lookbook) {
      setProblem(result.message || (publish ? "Couldn't publish. Try again." : "Couldn't unpublish. Try again."));
      return;
    }
    const slugs = [result.lookbook.slug, ...result.lookbook.previousSlugs].filter((slug): slug is string => Boolean(slug));
    if (slugs.length) void refreshPublicLookbooks(slugs).catch(() => {});
    onChanged(result.lookbook);
  }

  async function duplicate() {
    const result = await duplicateLookbook(lookbook.id);
    if (result.status === "success" && result.lookbook) onDuplicated(result.lookbook);
  }

  async function remove() {
    setBusy(true);
    const result = await deleteLookbook(lookbook.id);
    setBusy(false);
    setConfirming(false);
    if (result.status === "success") {
      if (result.changedSlugs?.length) void refreshPublicLookbooks(result.changedSlugs).catch(() => {});
      onDeleted();
    }
  }

  // A colleague's lookbook is seen, not edited: its card opens their live page, or a draft read-only.
  const mine = lookbook.mine !== false;
  const theirLive = !mine && live && Boolean(lookbook.slug);
  const owner = lookbook.ownerName || "a colleague";
  const liveSince = lookbook.publishedAt
    ? new Date(lookbook.publishedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
    : null;
  const shareable = live && Boolean(lookbook.slug);
  const openInNewTab = (href: string) => window.open(href, "_blank", "noopener,noreferrer");

  // History's ⋮ menu: it stays on screen however small the tile, and is a sheet on a phone.
  const actions = [
    mine && { icon: Pencil, label: "Edit", onSelect: () => router.push(`/live-lookbook/${lookbook.id}`) },
    mine && !live && { icon: Globe, label: "Publish", onSelect: () => void setLive(true) },
    mine && live && lookbook.hasUnpublishedChanges && { icon: Globe, label: "Update live page", onSelect: () => void setLive(true) },
    mine && live && { icon: Undo2, label: "Unpublish", onSelect: () => setAskUnpublish(true) },
    shareable && { icon: Copy, label: "Copy link", onSelect: () => void copy() },
    shareable && { icon: ExternalLink, label: "Open page", onSelect: () => openInNewTab(url) },
    shareable && { icon: WhatsAppIcon, label: "Share on WhatsApp", onSelect: () => openInNewTab(whatsappShareHref(`${lookbook.title}\n${url}`)) },
    !mine && { icon: Eye, label: "Preview", onSelect: onPreview },
    theirLive && canUnpublishTheirs && { icon: Undo2, label: "Unpublish", danger: true, onSelect: () => setAskUnpublish(true) },
    mine && { icon: Plus, label: "Duplicate", onSelect: () => void duplicate() },
    mine && onSaveAsTemplate && { icon: LayoutTemplate, label: "Save as template", onSelect: onSaveAsTemplate },
    mine && { icon: Trash2, label: "Delete", danger: true, onSelect: () => setConfirming(true) },
  ];

  const status = working
    ? working === "publish"
      ? "Publishing…"
      : "Unpublishing…"
    : live
      ? isLookbookExpired(lookbook)
        ? "Expired"
        : lookbook.hasUnpublishedChanges
          ? "Live · edits pending"
          : "Live"
      : "Draft";
  // Green for live, amber for live with edits waiting or past its last day, stone for a draft.
  const dot = live ? (lookbook.hasUnpublishedChanges || isLookbookExpired(lookbook) ? "#F59E0B" : "#10B981") : "#A8A29E";
  const initial = (lookbook.ownerName || "?").trim().charAt(0).toUpperCase();

  return (
    // The photo sits inset in the card, framed, and the card lifts a little under the pointer.
    <li className="group relative rounded-xl border border-white/[0.08] bg-surface-raised p-1.5 transition-all duration-200 [container-type:inline-size] hover:-translate-y-0.5 hover:border-gold/30 hover:shadow-[0_14px_36px_-20px_rgba(60,40,10,0.45)]">
      <Link
        href={mine ? `/live-lookbook/${lookbook.id}` : theirLive ? url : "#"}
        target={theirLive ? "_blank" : undefined}
        rel={theirLive ? "noopener noreferrer" : undefined}
        onClick={
          mine || theirLive
            ? undefined
            : (event) => {
                event.preventDefault();
                onPreview();
              }
        }
        title={mine || theirLive ? undefined : "Preview (read only)"}
        className="block"
      >
        <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-[#F4F1EC]">
          {lookbook.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the cover's own thumbnail
            <img src={lookbook.coverUrl} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
          ) : (
            <div className="flex h-full items-center justify-center text-faint">
              <Sparkles size={22} />
            </div>
          )}
          {/* A light chip with a status dot, kept clear of the controls in the other corner. */}
          <span className={cn(LIGHT_CHIP, "absolute left-2 top-2 flex max-w-[calc(100%-4.5rem)] items-center gap-1.5 px-2 py-[3px] text-[10.5px] font-semibold")}>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: dot }} />
            <span className="truncate">{status}</span>
          </span>
        </div>
        <div className="space-y-1 px-1.5 pb-1 pt-2.5">
          <p className="truncate text-[13px] font-semibold leading-snug text-cream">{lookbook.title}</p>
          {!mine && (
            <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-gold/15 text-[9px] font-bold text-gold">{initial}</span>
              <span className="truncate">{lookbook.ownerName || "A colleague"}</span>
            </p>
          )}
          <div className="flex items-center justify-between gap-2 text-[10.5px] text-faint">
            <span className="flex min-w-0 items-center gap-1">
              <Link2 size={11} className="shrink-0" />
              <span className="truncate">{copied ? "Link copied" : lookbook.slug ? `/l/${lookbook.slug}` : "No link yet"}</span>
            </span>
            <span className="shrink-0">{updated}</span>
          </div>
          {problem && <p className="text-[11px] text-red-400">{problem}</p>}
        </div>
      </Link>
      {/* Top right of the photo, as on History's tiles but light: the analytics (the owner's, once live) and the ⋮ share one pill. */}
      <div className="absolute right-3.5 top-3.5 flex items-center">
        {mine && live ? (
          <div className={cn(TILE_PILL, LIGHT_CHIP, "text-[13px]")}>
            <Link
              href={`/live-lookbook/${lookbook.id}/analytics`}
              aria-label="Analytics"
              title="Analytics: visits, taps and visitors"
              className={cn(TILE_PILL_BUTTON, LIGHT_HOVER)}
            >
              <BarChart3 size="0.95em" />
            </Link>
            <TileActionsMenu inPill title={lookbook.title} actions={actions} className={LIGHT_HOVER} />
          </div>
        ) : (
          <TileActionsMenu title={lookbook.title} actions={actions} className={cn(LIGHT_CHIP, "text-[13px] hover:bg-[#FFFFFF]")} />
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title="Delete this lookbook?"
        message={
          <>
            <strong>{lookbook.title}</strong> will be deleted{live ? " and its link will stop working" : ""}. This can&apos;t be undone.
          </>
        }
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
      <ConfirmDialog
        open={askUnpublish}
        title={mine ? "Unpublish this lookbook?" : `Unpublish ${owner}'s lookbook?`}
        message={
          <div className="space-y-2">
            <p>
              <strong className="text-cream">{lookbook.title}</strong>
              {!mine && (
                <>
                  {" "}
                  by <strong className="text-cream">{owner}</strong>
                </>
              )}
              {liveSince && <> · live since {liveSince}</>}
            </p>
            <p>
              Anyone who opens <strong className="text-cream">/l/{lookbook.slug}</strong> — customers it was shared with included — will
              see &ldquo;This page isn&apos;t available&rdquo; instead.
            </p>
            <p>
              {mine
                ? "It stays here as a draft, and you can publish it again any time."
                : `It stays in ${owner}'s lookbooks as a draft, and they can publish it again. This is recorded in the audit log.`}
            </p>
          </div>
        }
        confirmLabel="Unpublish"
        busy={working === "unpublish"}
        onConfirm={() => void setLive(false).then(() => setAskUnpublish(false))}
        onCancel={() => setAskUnpublish(false)}
      />
    </li>
  );
}

/**
 * A colleague's lookbook, read-only: its working copy drawn as their client
 * would see it once published. How a draft, which has no public page yet, is
 * seen at all. Nothing here edits or saves.
 */
function LookbookPreview({ lookbook, onClose }: { lookbook: LookbookSummary; onClose: () => void }) {
  const [design, setDesign] = useState<LookbookDesign | null>(null);
  const [failed, setFailed] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  useEscapeKey(onClose);

  useEffect(() => {
    let live = true;
    fetchLookbookPreview(lookbook.id).then((result) => {
      if (!live) return;
      if (result.status === "success" && result.lookbook) setDesign(normalizeDesign(result.lookbook.design));
      else setFailed(result.message || "Couldn't open this lookbook. Try again.");
    });
    return () => {
      live = false;
    };
  }, [lookbook.id]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview of ${lookbook.title}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/70 p-3 backdrop-blur-sm md:p-6"
      onClick={onClose}
    >
      <div
        className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-surface-deep shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-2.5">
          <span className="flex items-center gap-1 rounded-full bg-gold/10 px-2 py-0.5 text-[10.5px] font-semibold text-gold">
            {lookbook.status === "published" ? <Globe size={10} /> : <Pencil size={10} />}
            {lookbook.status !== "published" ? "Draft" : isLookbookExpired(lookbook) ? "Expired" : "Live"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-cream">{lookbook.title}</p>
            <p className="truncate text-[11px] text-faint">
              {lookbook.ownerName || "A colleague"}&apos;s lookbook · read only
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-white/[0.06] hover:text-cream"
          >
            <X size={16} />
          </button>
        </div>
        <div ref={scroller} className="slim-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {design ? (
            <LookbookRenderer design={design} mode="preview" scrollRoot={scroller} className="min-h-full" />
          ) : (
            <p className={cn("p-6 text-center text-[13px]", failed ? "text-red-400" : "text-faint")}>{failed || "Opening…"}</p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

