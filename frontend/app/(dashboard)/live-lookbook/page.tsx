"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BarChart3, Check, Copy, ExternalLink, Globe, LayoutTemplate, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, Undo2, UserRound, Users } from "lucide-react";
import { MemberFilter } from "../history/HistoryFilters";
import { BLANK_START, CreateLookbookDialog, type LookbookStart } from "@/components/lookbook/CreateLookbookDialog";
import { SaveAsTemplateDialog, TemplateTile } from "@/components/lookbook/TemplateTile";
import { WhatsAppIcon } from "@/components/lookbook/WhatsAppIcon";
import { ConfirmDialog } from "@/components/studio/ConfirmDialog";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import {
  deleteLookbook,
  deleteLookbookTemplate,
  duplicateLookbook,
  listLookbooks,
  listLookbookTemplates,
  publishLookbook,
  unpublishLookbook,
  type LookbookSummary,
  type LookbookTemplate,
} from "@/lib/api";
import { normalizeDesign } from "@/lib/lookbook/defaults";
import { whatsappShareHref } from "@/lib/lookbook/media";
import { useAuth } from "@/lib/auth-context";
import { LOOKBOOK_PERMISSION } from "@/lib/lookbook/access";
import { publicUrl } from "@/lib/lookbook/slug";
import { can } from "@/lib/permissions";
import { useDismissable } from "@/lib/useEscapeKey";
import { cn } from "@/lib/utils";
import { refreshPublicLookbooks } from "./actions";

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
  const [members, setMembers] = useState<string[]>([]);
  const [creating, setCreating] = useState<LookbookStart | null>(null);
  const [templates, setTemplates] = useState<LookbookTemplate[]>([]);
  const [savingAs, setSavingAs] = useState<LookbookSummary | null>(null);
  const [removing, setRemoving] = useState<LookbookTemplate | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  // The role is only a label here; the server checks it again on every template write.
  const isAdmin = Boolean(user?.isSuperAdmin || user?.role === "admin");

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    setFailed(false);
    listLookbooks(team).then((result) => {
      if (!live) return;
      if (result.status === "success" && result.lookbooks) {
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
  const shown = (lookbooks ?? []).filter((lb) => {
    if (!team || members.length === 0) return true;
    return members.includes(lb.mine === false ? lb.ownerName ?? "" : me);
  });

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
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{team ? "Team lookbooks" : "Your lookbooks"}</h2>
            {canReadTeam && (
              <div className="flex items-center gap-2">
                {team && <MemberFilter members={colleagues} selected={members} onChange={setMembers} compact self={me || undefined} />}
                <div role="group" aria-label="Whose lookbooks" className="flex items-center gap-0.5 rounded-full border border-white/10 bg-surface-raised p-0.5">
                  {([[false, "Mine", UserRound], [true, "Team", Users]] as const).map(([value, label, Icon]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={team === value}
                      onClick={() => {
                        setTeam(value);
                        setMembers([]);
                      }}
                      className={cn(
                        "flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors",
                        team === value ? "bg-gold text-black" : "text-muted hover:text-cream"
                      )}
                    >
                      <Icon size={12} /> {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <ul className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {/* First: a clean slate to design from, nothing to undo. */}
            <li>
              <button
                type="button"
                onClick={() => setCreating(BLANK_START)}
                className="group flex h-full min-h-[9rem] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-gold/45 bg-surface-raised px-4 text-center transition-all hover:-translate-y-0.5 hover:border-gold/70 hover:shadow-[0_12px_40px_-18px_rgba(0,0,0,0.35)]"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-gold/40 bg-gold/10 text-gold transition-transform group-hover:scale-105">
                  <Plus size={22} strokeWidth={1.6} />
                </span>
                <span className="text-[14px] font-semibold text-cream">New lookbook</span>
                <span className="max-w-[16rem] text-[11.5px] leading-relaxed text-faint">Start fresh with a clean page, and add the cards you want, your way.</span>
              </button>
            </li>
            {shown.map((lookbook) => (
              <LookbookTile
                key={lookbook.id}
                lookbook={lookbook}
                onSaveAsTemplate={isAdmin ? () => setSavingAs(lookbook) : undefined}
                onDuplicated={(copy) => setLookbooks((list) => (list ? [copy, ...list] : [copy]))}
                onDeleted={() => setLookbooks((list) => list?.filter((entry) => entry.id !== lookbook.id) ?? null)}
                onChanged={(next) => setLookbooks((list) => list?.map((entry) => (entry.id === next.id ? { ...entry, ...next } : entry)) ?? null)}
              />
            ))}
          </ul>
          {failed && <p className="text-[13px] text-red-400">Couldn&apos;t load your lookbooks. Refresh to try again.</p>}
        </section>

        {templates.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Templates</h2>
            <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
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
  onSaveAsTemplate,
  onDuplicated,
  onDeleted,
  onChanged,
}: {
  lookbook: LookbookSummary;
  /** Given to admins only. */
  onSaveAsTemplate?: () => void;
  onDuplicated: (copy: LookbookSummary) => void;
  onDeleted: () => void;
  /** The lookbook after a publish or unpublish, to show in its place. */
  onChanged: (next: LookbookSummary) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [working, setWorking] = useState<"publish" | "unpublish" | null>(null);
  const [problem, setProblem] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  useDismissable(menuRef, menu, closeMenu);

  const live = lookbook.status === "published";
  const url = lookbook.slug ? publicUrl(lookbook.slug) : "";
  const updated = new Date(lookbook.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* the link is shown in the builder to copy by hand */
    }
    setMenu(false);
  }

  /** Publish, update or unpublish, right from the list. The public page's cache is cleared at once. */
  async function setLive(publish: boolean) {
    setMenu(false);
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
    setMenu(false);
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

  // A colleague's lookbook is seen, not edited: its card opens their live page when there is one.
  const mine = lookbook.mine !== false;
  const theirLive = !mine && live && Boolean(lookbook.slug);

  return (
    <li className={cn("group relative rounded-xl border border-white/[0.08] bg-surface-raised transition-colors hover:border-gold/30", menu && "z-30")}>
      <Link
        href={mine ? `/live-lookbook/${lookbook.id}` : theirLive ? url : "#"}
        target={theirLive ? "_blank" : undefined}
        rel={theirLive ? "noopener noreferrer" : undefined}
        onClick={mine || theirLive ? undefined : (event) => event.preventDefault()}
        className={cn("block", !mine && !theirLive && "cursor-default")}
      >
        <div className="relative aspect-[4/3] overflow-hidden rounded-t-xl bg-gradient-to-br from-black/[0.04] to-black/[0.09]">
          {lookbook.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the cover's own thumbnail
            <img src={lookbook.coverUrl} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
          ) : (
            <div className="flex h-full items-center justify-center text-faint">
              <Sparkles size={22} />
            </div>
          )}
          <span
            className={cn(
              "absolute left-2.5 top-2.5 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold backdrop-blur",
              live ? "bg-emerald-500/85 text-white" : "bg-black/55 text-white/90"
            )}
          >
            {live ? <Globe size={10} /> : <Pencil size={10} />}
            {working ? (working === "publish" ? "Publishing…" : "Unpublishing…") : live ? (lookbook.hasUnpublishedChanges ? "Live · edits pending" : "Live") : "Draft"}
          </span>
        </div>
        <div className="space-y-0.5 px-3.5 py-3">
          <p className="truncate text-[13px] font-semibold text-cream">{lookbook.title}</p>
          {!mine && (
            <p className="flex items-center gap-1 truncate text-[11.5px] font-medium text-gold">
              <UserRound size={11} className="shrink-0" /> {lookbook.ownerName || "A colleague"}
            </p>
          )}
          <p className="truncate text-[11.5px] text-faint">
            {lookbook.slug ? `/l/${lookbook.slug}` : "No link yet"} · {updated}
          </p>
          {problem && <p className="text-[11px] text-red-400">{problem}</p>}
        </div>
      </Link>
      {/* Beside the three dots: who opened the page and what they did. Only for the page's owner, and only once there is a link to open. */}
      {mine && live && (
        <Link
          href={`/live-lookbook/${lookbook.id}/analytics`}
          aria-label="Analytics"
          title="Analytics: visits, taps and visitors"
          className="absolute right-11 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition-opacity hover:bg-black/70"
        >
          <BarChart3 size={14} />
        </Link>
      )}
      {(mine || theirLive) && (
      <div ref={menuRef} className="absolute right-2 top-2">
        <button
          type="button"
          aria-label="More"
          onClick={() => setMenu((value) => !value)}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition-opacity hover:bg-black/70"
        >
          {copied ? <Check size={14} /> : <MoreHorizontal size={14} />}
        </button>
        {menu && (
          <div className="absolute right-0 top-full z-20 mt-1 w-48 overflow-hidden rounded-lg border border-white/[0.1] bg-surface-raised py-1 shadow-xl">
            {mine && <MenuItem icon={<Pencil size={13} />} label="Edit" href={`/live-lookbook/${lookbook.id}`} />}
            {mine && <MenuRule />}
            {mine && !live && <MenuItem icon={<Globe size={13} />} label="Publish" onClick={() => void setLive(true)} />}
            {mine && live && lookbook.hasUnpublishedChanges && <MenuItem icon={<Globe size={13} />} label="Update live page" onClick={() => void setLive(true)} />}
            {mine && live && <MenuItem icon={<Undo2 size={13} />} label="Unpublish" onClick={() => void setLive(false)} />}
            {live && lookbook.slug && (
              <>
                <MenuItem icon={<Copy size={13} />} label="Copy link" onClick={copy} />
                <MenuItem icon={<ExternalLink size={13} />} label="Open page" href={url} external />
                <MenuItem icon={<WhatsAppIcon size={13} />} label="Share on WhatsApp" href={whatsappShareHref(`${lookbook.title}
${url}`)} external />
              </>
            )}
            {mine && <MenuRule />}
            {mine && <MenuItem icon={<Plus size={13} />} label="Duplicate" onClick={duplicate} />}
            {mine && onSaveAsTemplate && (
              <MenuItem
                icon={<LayoutTemplate size={13} />}
                label="Save as template"
                onClick={() => {
                  setMenu(false);
                  onSaveAsTemplate();
                }}
              />
            )}
            {mine && <MenuItem
              icon={<Trash2 size={13} />}
              label="Delete"
              danger
              onClick={() => {
                setMenu(false);
                setConfirming(true);
              }}
            />}
          </div>
        )}
      </div>
      )}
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
    </li>
  );
}

function MenuRule() {
  return <div className="my-1 h-px bg-white/[0.08]" />;
}

function MenuItem({ icon, label, onClick, href, external, danger }: { icon: React.ReactNode; label: string; onClick?: () => void; href?: string; external?: boolean; danger?: boolean }) {
  const className = cn(
    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12.5px] transition-colors hover:bg-white/[0.05]",
    danger ? "text-red-400" : "text-cream"
  );
  if (href) {
    return external ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {icon} {label}
      </a>
    ) : (
      <Link href={href} className={className}>
        {icon} {label}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      {icon} {label}
    </button>
  );
}
