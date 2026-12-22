"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, ImagePlus, Loader2, Pencil, Send, Undo2, UserCheck, Users, X } from "lucide-react";
import { MultiSelect, Select } from "@/components/ui/Select";
import { ChipPicker } from "@/components/admin/ChipPicker";
import { Modal } from "@/components/admin/Modal";
import { RichTextEditor } from "@/components/admin/RichTextEditor";
import { AnnotationOverlay } from "@/components/studio/AnnotationOverlay";
import { uploadFrame } from "@/components/studio/UploadPrompt";
import { compressGraphic } from "@/lib/image";
import { UpdateCard, UpdateDetail } from "@/components/nav/UpdateCard";
import { getAnnouncementStatus, listMembers, sendAnnouncement, type Member, type Organization, type UpdateAudience } from "@/lib/api";
import { htmlToText, textToHtml } from "@/lib/richText";
import { UPDATE_PAGES } from "@/lib/updatePages";
import { UPDATE_TEMPLATES } from "@/lib/updateTemplates";
import { cn } from "@/lib/utils";

/** Matches the backend's limit. */
const MAX_SHOTS = 4;
const MAX_MESSAGE = 4000;
/** A screenshot as it will be sent, and as it was before any marks. */
type Shot = { id: string; src: string; original: string };
type Kind = UpdateAudience["kind"];
const FIELD = "w-full rounded-lg border border-white/10 bg-surface-raised px-3 py-2 text-sm text-cream placeholder:text-faint outline-none transition-colors focus:border-gold/50";
const AUDIENCES = [
  { value: "all", label: "Everyone", icon: Users },
  { value: "org", label: "Organization", icon: Building2 },
  { value: "users", label: "Picked people", icon: UserCheck },
] as const;

/**
 * Send an update — what changed on the site — to everyone, one organization or
 * picked people: on their screen in Sparkle, as a system notification, by email, or any mix.
 * `person` pre-picks one member (the mail icon on a member row).
 */
export function SendUpdateDialog({
  organizations,
  person,
  onClose,
}: {
  organizations: Organization[];
  person?: { orgId: string; member: Member };
  onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>(person ? "users" : "all");
  /** Whose members the Picked people tab lists. */
  const [fromOrgs, setFromOrgs] = useState<string[]>([person?.orgId ?? organizations[0]?.id].filter((id): id is string => Boolean(id)));
  /** The organizations ticked on the Organization tab. */
  const [orgIds, setOrgIds] = useState<string[]>([]);
  const [membersByOrg, setMembersByOrg] = useState<Record<string, Member[]>>({});
  const [picked, setPicked] = useState<string[]>(person ? [person.member.id] : []);
  const [title, setTitle] = useState("");
  /** The message with its formatting; `message` is the same words without it. */
  const [html, setHtml] = useState("");
  const message = html && htmlToText(html);
  const [shots, setShots] = useState<Shot[]>([]);
  /** The screenshot being drawn on. */
  const [marking, setMarking] = useState<Shot | null>(null);
  /** The pages the update is about; their pictures lead the full update. */
  const [pages, setPages] = useState<string[]>([]);
  const [inApp, setInApp] = useState(true);
  const [email, setEmail] = useState(false);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  /** The pop-up from Windows, Android and so on, for whoever turned it on. */
  const [system, setSystem] = useState(false);
  const [systemConfigured, setSystemConfigured] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [openedAt] = useState(() => new Date().toISOString());
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    getAnnouncementStatus().then((res) => {
      setEmailConfigured(Boolean(res.emailConfigured));
      setSystemConfigured(Boolean(res.systemConfigured));
    });
  }, []);

  const addShots = useCallback(async (files: File[]) => {
    const pictures = files.filter((file) => file.type.startsWith("image/"));
    if (!pictures.length) return setError("Choose a picture: a JPEG, PNG or WebP.");
    setError("");
    try {
      // Up to 2048px and lossless for a PNG, so small text on a page stays readable.
      const added = await Promise.all(pictures.slice(0, MAX_SHOTS).map((file) => compressGraphic(file, 2048)));
      setShots((now) => [...now, ...added.map((src) => ({ id: crypto.randomUUID(), src, original: src }))].slice(0, MAX_SHOTS));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't read that picture.");
    }
  }, []);
  const setShotSrc = (id: string, change: (shot: Shot) => string) =>
    setShots((now) => now.map((shot) => (shot.id === id ? { ...shot, src: change(shot) } : shot)));

  // Paste a screenshot anywhere in the dialog. Copied text can carry a picture of itself: that stays text.
  useEffect(() => {
    if (marking || result) return;
    function onPaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (!files.length || event.clipboardData?.types.includes("text/plain")) return;
      event.preventDefault();
      addShots(files);
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addShots, marking, result]);

  // The people to pick from: every ticked organization's members, fetched once each.
  useEffect(() => {
    if (kind !== "users") return;
    for (const id of fromOrgs) {
      if (membersByOrg[id]) continue;
      listMembers(id).then((res) => {
        if (!res.members) return setError(res.message || "Couldn't load the members.");
        setMembersByOrg((now) => ({ ...now, [id]: res.members!.filter((member) => member.status !== "removed") }));
      });
    }
  }, [kind, fromOrgs, membersByOrg]);
  const people = organizations
    .filter((org) => fromOrgs.includes(org.id))
    .flatMap((org) => (membersByOrg[org.id] ?? []).map((member) => ({ member, orgName: org.name })));
  // Unticking an organization drops its people from the send.
  const pickedNow = picked.filter((id) => people.some(({ member }) => member.id === id));

  const audience: UpdateAudience =
    kind === "org" ? { kind, tenantIds: orgIds } : kind === "users" ? { kind, userIds: pickedNow } : { kind: "all" };
  const canSend = title.trim() && message && message.length <= MAX_MESSAGE && (inApp || email || system) && (kind !== "users" || pickedNow.length > 0) && (kind !== "org" || orgIds.length > 0);

  async function send() {
    setSending(true);
    setError("");
    const res = await sendAnnouncement({ title, message, html, pages, images: shots.map((shot) => shot.src), audience, inApp, email, system });
    setSending(false);
    if (res.status !== "success") return setError(res.message || "Couldn't send that.");
    const failed = res.failed?.length ?? 0;
    setResult(
      `Sent to ${res.recipients} ${res.recipients === 1 ? "person" : "people"}` +
        (system ? ` · system notification to ${res.notified}` : "") +
        (email ? ` · ${res.emailed} emailed${failed ? `, ${failed} failed (${res.failed?.join(", ")})` : ""}` : "")
    );
  }

  const chosen = organizations.filter((org) => orgIds.includes(org.id));
  const reach = chosen.reduce((sum, org) => sum + org.memberCount, 0);
  const summary =
    kind === "all"
      ? "Goes to every member of every organization"
      : kind === "org"
        ? chosen.length
          ? `Goes to ${chosen.map((org) => org.name).join(", ")} · ${reach} member${reach === 1 ? "" : "s"}`
          : "Tick the organizations that should get it"
        : `${pickedNow.length} ${pickedNow.length === 1 ? "person" : "people"} picked`;
  const preview = { title: title.trim() || "Title", body: message || "What changed?", html: html || undefined, pages, images: shots.map((shot) => shot.src), createdAt: openedAt };
  return (
    <Modal onClose={onClose} className={result ? "max-w-lg" : kind === "all" ? "max-w-2xl" : "max-w-4xl"}>
      <div className="space-y-2 border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-4">
        <h2 className="mr-auto text-sm font-semibold text-cream">Send an update</h2>
        {!result && (
          <>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-cream">
              <input type="checkbox" checked={inApp} onChange={(event) => setInApp(event.target.checked)} className="accent-[#a07828]" />
              On screen
            </label>
            <label
              title={systemConfigured === false ? "System notifications aren't set up on the server yet" : "A pop-up even when Sparkle is closed, for people who turned notifications on"}
              className={cn("flex items-center gap-1.5 text-xs", systemConfigured === false ? "cursor-not-allowed text-faint" : "cursor-pointer text-cream")}
            >
              <input
                type="checkbox"
                checked={system}
                disabled={systemConfigured === false}
                onChange={(event) => setSystem(event.target.checked)}
                className="accent-[#a07828]"
              />
              System{systemConfigured === false && " (not set up)"}
            </label>
            <label
              title={emailConfigured === false ? "Email isn't set up on the server yet" : undefined}
              className={cn("flex items-center gap-1.5 text-xs", emailConfigured === false ? "cursor-not-allowed text-faint" : "cursor-pointer text-cream")}
            >
              <input
                type="checkbox"
                checked={email}
                disabled={emailConfigured === false}
                onChange={(event) => setEmail(event.target.checked)}
                className="accent-[#a07828]"
              />
              Email{emailConfigured === false && " (not set up)"}
            </label>
          </>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-muted hover:bg-white/[0.07] hover:text-cream">
          <X size={16} />
        </button>
        </div>
        {!result && (
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-surface-raised p-0.5">
            {AUDIENCES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors",
                  kind === value ? "bg-gold/15 font-semibold text-gold" : "text-muted hover:bg-white/[0.06]"
                )}
              >
                <Icon size={13} className="shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {result ? (
        <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
          <CheckCircle2 size={32} className="text-success" />
          <p className="text-sm text-cream">{result}</p>
          <button onClick={onClose} className="rounded-lg border border-gold/30 bg-gold/15 px-5 py-2 text-xs font-semibold text-gold hover:bg-gold/25">
            Done
          </button>
        </div>
      ) : (
        <>
          <div className={cn("grid gap-3 p-4", kind !== "all" && "md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
            {kind !== "all" && (
            <section className="flex h-[min(26rem,calc(100dvh-15rem))] min-w-0 flex-col gap-2">
              {kind === "org" ? (
                <ChipPicker
                  key="org"
                  options={organizations.map((org) => ({ id: org.id, label: org.name, hint: `${org.memberCount} members` }))}
                  picked={orgIds}
                  onChange={setOrgIds}
                  placeholder="Search organizations"
                />
              ) : (
                <>
                  <MultiSelect
                    values={fromOrgs}
                    onChange={setFromOrgs}
                    options={organizations.map((org) => ({ value: org.id, label: org.name }))}
                    emptyLabel="Choose organizations"
                    searchable
                    ariaLabel="Organizations"
                    className={FIELD}
                  />
                  <ChipPicker
                    options={people.map(({ member, orgName }) => ({
                      id: member.id,
                      label: member.name || member.email,
                      hint: [member.name && member.email, fromOrgs.length > 1 && orgName].filter(Boolean).join(" · ") || undefined,
                    }))}
                    picked={pickedNow}
                    onChange={setPicked}
                    placeholder="Search people"
                  />
                </>
              )}
            </section>
            )}

            <section className="flex h-[min(32rem,calc(100dvh-15rem))] min-w-0 flex-col gap-2 overflow-y-auto">
              <Select
                value=""
                onChange={(value) => {
                  const template = UPDATE_TEMPLATES[Number(value)];
                  if (!template) return;
                  setTitle(template.title);
                  setHtml(textToHtml(template.message));
                  setPages([...template.pages]);
                }}
                options={[
                  { value: "", label: "Start from a recent change (optional)" },
                  ...UPDATE_TEMPLATES.map((template, index) => ({ value: String(index), label: template.label })),
                ]}
                ariaLabel="Pick a ready-made update"
                className={FIELD}
              />
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={140}
                placeholder="Title"
                aria-label="Title"
                className={cn(FIELD, "font-semibold")}
              />
              <MultiSelect
                values={pages}
                onChange={(next) => setPages(next.slice(0, 4))}
                options={UPDATE_PAGES.map((page) => ({ value: page.href, label: page.label }))}
                emptyLabel="Which pages changed? (up to 4)"
                searchable
                ariaLabel="Pages that changed"
                className={FIELD}
              />
              <RichTextEditor value={html} onChange={setHtml} label="Message" placeholder="What changed?" className="min-h-40 flex-1" />
              {message.length > 3500 && <p className={cn("text-right text-[10px]", message.length > MAX_MESSAGE ? "text-error" : "text-faint")}>{message.length} / {MAX_MESSAGE}</p>}
              {(inApp || system) && (
                <div className="flex shrink-0 flex-wrap gap-2">
                  {shots.map((shot, index) => (
                    <div key={shot.id} className="w-32 overflow-hidden rounded-lg border border-white/10 bg-surface">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a local data URI */}
                      <img src={shot.src} alt={`Screenshot ${index + 1}`} className="h-16 w-full object-cover object-top" />
                      <div className="flex items-center gap-0.5 p-0.5">
                        <button type="button" onClick={() => setMarking(shot)} className="flex flex-1 items-center justify-center gap-1 rounded px-1 py-1 text-[10px] font-semibold text-gold hover:bg-gold/15">
                          <Pencil size={11} /> Mark up
                        </button>
                        {shot.src !== shot.original && (
                          <button type="button" onClick={() => setShotSrc(shot.id, (now) => now.original)} title="Remove the marks" aria-label={`Remove the marks on screenshot ${index + 1}`} className="rounded p-1 text-muted hover:bg-white/[0.07] hover:text-cream">
                            <Undo2 size={11} />
                          </button>
                        )}
                        <button type="button" onClick={() => setShots((now) => now.filter((item) => item.id !== shot.id))} title="Remove" aria-label={`Remove screenshot ${index + 1}`} className="rounded p-1 text-muted hover:bg-white/[0.07] hover:text-error">
                          <X size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {shots.length < MAX_SHOTS && (
                    <label className={cn(uploadFrame(), "flex min-h-12 min-w-32 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-[11px] text-muted focus-within:border-gold")}>
                      <ImagePlus size={14} className="shrink-0 text-gold" />
                      <span><b className="font-semibold text-cream">Add a screenshot</b> of the page, or paste one, then mark what changed</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="sr-only"
                        onChange={(event) => {
                          addShots(Array.from(event.target.files ?? []));
                          event.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </div>
              )}
              {inApp && (
                <div className="shrink-0 space-y-1">
                  <p className="text-[10px] text-muted">What people will see. Click it to open the full update.</p>
                  <UpdateCard update={preview} onOpen={() => setPreviewing(true)} disabled={!title.trim() && !message} />
                </div>
              )}
            </section>
          </div>

          <div className="flex items-center gap-2 border-t border-white/10 px-4 py-2.5">
            {/* A failed send is said here, where it shows without scrolling. */}
            <p role="status" className={cn("min-w-0 flex-1 text-xs", error ? "text-error" : "truncate text-muted")}>
              {error || summary}
            </p>
            <button onClick={onClose} className="rounded-lg border border-white/15 px-3.5 py-2 text-xs text-muted hover:text-cream">
              Cancel
            </button>
            <button
              onClick={send}
              disabled={!canSend || sending}
              className="flex items-center gap-1.5 rounded-lg bg-gold px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              Send
            </button>
          </div>
        </>
      )}
      {marking && (
        <AnnotationOverlay
          fullscreen
          src={marking.src}
          attachLabel="Done"
          defaultTool="arrow"
          defaultWidth={8}
          onAttach={(src) => {
            setShotSrc(marking.id, () => src);
            setMarking(null);
          }}
          onClose={() => setMarking(null)}
        />
      )}
      {previewing && <UpdateDetail update={preview} onClose={() => setPreviewing(false)} />}
    </Modal>
  );
}
