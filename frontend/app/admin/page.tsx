"use client";

import { Fragment, useState, type FormEvent } from "react";
import { Activity, Check, ChevronDown, ChevronRight, Copy, Download, FileDown, Loader2, Mail, Plus, Trash2, UserPlus } from "lucide-react";
import {
  listOrganizations,
  createOrganization,
  updateOrganization,
  deleteOrganization,
  listMembers,
  addMember,
  updateMember,
  deleteMember,
  getGrantCatalogue,
  listAppUsers,
  grantCredits,
  type Organization,
  type Member,
  type GrantGroup,
  type AppUser,
} from "@/lib/api";
import { MemberRows } from "@/components/admin/MemberRows";
import { AddMemberPanel } from "@/components/admin/AddMemberPanel";
import { MoveMemberPanel } from "@/components/admin/MoveMemberPanel";
import { Modal } from "@/components/admin/Modal";
import { SendUpdateDialog } from "@/components/admin/SendUpdateDialog";
import { Select, type SelectOption } from "@/components/ui/Select";
import { FilterChecklist, TableFilterBar } from "@/components/admin/TableFilterBar";
import { useMemberFilter } from "@/components/admin/MemberFilterBar";
import { GrantHistory } from "@/components/admin/GrantHistory";
import { CELL, HEAD_ROW, TABLE_FRAME } from "@/components/admin/table";
import { CreditAmountPicker } from "@/components/admin/CreditAmountDialog";
import { ErrorBanner } from "@/components/admin/ErrorBanner";
import { useConsoleLoad } from "@/components/admin/useConsoleLoad";
import { cn } from "@/lib/utils";

const ORG_STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "trial", label: "Trial" },
  { value: "suspended", label: "Suspended" },
  { value: "archived", label: "Archived" },
];

const STATUS_TONE: Record<Organization["status"], string> = {
  active: "border-success/30 bg-success/10 text-success",
  trial: "border-gold/30 bg-gold/10 text-gold",
  suspended: "border-error/25 bg-error/[0.08] text-error",
  archived: "border-white/15 bg-white/[0.06] text-faint",
};

/** Common zones first; the full IANA list after, where the runtime provides one. */
const COMMON_TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "UTC"];

/** Built once — the IANA list is ~400 zones, and every org row asks for it on every render. */
let zoneOptions: SelectOption[] | null = null;

function allZoneOptions() {
  if (!zoneOptions) {
    let all: string[] = [];
    try {
      all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
    } catch {
      all = [];
    }
    zoneOptions = [...new Set([...COMMON_TIMEZONES, ...all])].map((zone) => ({ value: zone, label: zone }));
  }
  return zoneOptions;
}

/** The shared list, with the org's own zone in front only when the runtime doesn't list it. */
function timezoneOptions(current: string) {
  const all = allZoneOptions();
  return !current || all.some((option) => option.value === current) ? all : [{ value: current, label: current }, ...all];
}

const EXPORT_OPTIONS: SelectOption[] = [
  {
    value: "copy",
    label: (
      <span className="flex items-center gap-2">
        <Copy size={12} /> Copy email addresses
      </span>
    ),
  },
  {
    value: "excel",
    label: (
      <span className="flex items-center gap-2">
        <Download size={12} /> Download Excel
      </span>
    ),
  },
];

/** An organization's current people, read fresh for copying or saving their emails. */
async function fetchPeople(orgId: string) {
  const result = await listMembers(orgId);
  if (result.status !== "success") throw new Error(result.message || "Could not load members");
  return (result.members ?? []).filter((member) => member.status !== "removed");
}

const loadOrgsAndCatalogue = () => Promise.all([listOrganizations(), getGrantCatalogue()]);

export default function ConsolePage() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [groups, setGroups] = useState<GrantGroup[]>([]);

  // Which organization is expanded, and its roster once fetched.
  const [openId, setOpenId] = useState<string | null>(null);
  const [members, setMembers] = useState<Record<string, Member[]>>({});
  const [loadingMembers, setLoadingMembers] = useState(false);

  // The central pool, fetched once and reused by every add panel.
  const [appUsers, setAppUsers] = useState<AppUser[]>([]);
  const [centralError, setCentralError] = useState("");
  const [centralLoading, setCentralLoading] = useState(false);
  const [addingTo, setAddingTo] = useState<string | null>(null);

  /**
   * Who a grant is about to go to — an organization's pool when `userId` is
   * null, otherwise one person. Held here rather than in each row so the
   * dialog is mounted once and the amount cannot be typed into the wrong
   * row's box.
   */
  const [grantTarget, setGrantTarget] = useState<{
    orgId: string;
    orgName: string;
    userId: string | null;
    holder: string;
  } | null>(null);
  const [granting, setGranting] = useState(false);

  const [newName, setNewName] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [orgQuery, setOrgQuery] = useState("");
  const [orgStatuses, setOrgStatuses] = useState<string[]>([]);
  // One filter for whichever organization is expanded — only one is open at a time.
  const memberFilter = useMemberFilter();
  /** The organization whose grant history is open. */
  const [historyFor, setHistoryFor] = useState<Organization | null>(null);
  /** "Send an update" open — for everyone, or pre-picked to one member. */
  const [sendingUpdate, setSendingUpdate] = useState<{ orgId: string; member: Member } | "open" | null>(null);
  /** "Move to another organization" open for this person. */
  const [moving, setMoving] = useState<{ orgId: string; member: Member } | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** The organization whose emails were just copied, to tick its button. */
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Folds an organization list into state, returning the error to show if it
  // failed. Only ever called from a promise callback or an event handler —
  // never synchronously inside an effect, which would cascade.
  function applyOrgs(orgs: Awaited<ReturnType<typeof listOrganizations>>) {
    if (orgs.status === "success") setOrganizations(orgs.organizations ?? []);
    else return orgs.message || "Could not load organizations";
  }

  const { loading, error, setError } = useConsoleLoad(loadOrgsAndCatalogue, ([orgs, catalogue]) => {
    if (catalogue.status === "success") setGroups(catalogue.groups ?? []);
    return applyOrgs(orgs);
  });

  async function reloadOrgs() {
    try {
      const message = applyOrgs(await listOrganizations());
      if (message) setError(message);
    } catch {
      setError("Could not reach the server");
    }
  }

  /**
   * Issues the grant, then refreshes both views it changed: the organization
   * row's total and — when the grant went to a person and their roster is on
   * screen — that member's own balance.
   */
  async function submitGrant(amount: number) {
    if (!grantTarget) return;
    setGranting(true);
    setError("");
    try {
      const res = await grantCredits({
        tenantId: grantTarget.orgId,
        userId: grantTarget.userId,
        amount,
      });
      if (res.status !== "success") {
        setError(res.message || "Could not grant those credits");
        return;
      }
      await reloadOrgs();
      if (members[grantTarget.orgId]) await loadMembers(grantTarget.orgId);
    } catch {
      setError("Could not reach the server");
    } finally {
      setGranting(false);
      setGrantTarget(null);
    }
  }

  async function loadMembers(orgId: string) {
    setLoadingMembers(true);
    try {
      const result = await listMembers(orgId);
      if (result.status === "success") {
        setMembers((current) => ({ ...current, [orgId]: result.members ?? [] }));
      } else {
        setError(result.message || "Could not load members");
      }
    } catch {
      setError("Could not reach the server");
    } finally {
      setLoadingMembers(false);
    }
  }

  async function toggleOpen(orgId: string) {
    if (openId === orgId) {
      setOpenId(null);
      return;
    }
    setOpenId(orgId);
    setAddingTo(null);
    // Always re-read on expand: live session counts go stale in seconds.
    await loadMembers(orgId);
  }

  /** The central pool is the same for every organization, so fetch it once. */
  async function ensureAppUsers() {
    if (appUsers.length > 0 || centralLoading) return;

    setCentralLoading(true);
    setCentralError("");
    try {
      const result = await listAppUsers();
      if (result.status === "success") setAppUsers(result.users ?? []);
      else setCentralError(result.message || "Could not load the central user list");
    } catch {
      setCentralError("Could not reach the server");
    } finally {
      setCentralLoading(false);
    }
  }

  async function openAddPanel(orgId: string) {
    if (openId !== orgId) await toggleOpen(orgId);
    setAddingTo(orgId);
    await ensureAppUsers();
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!newName.trim()) return;

    setCreating(true);
    setError("");
    try {
      const result = await createOrganization(newName.trim());
      if (result.status === "success") {
        setNewName("");
        setShowNew(false);
        await reloadOrgs();
      } else {
        // The slug is derived from the name, so a duplicate name is the usual cause.
        setError(result.message || "Could not create that organization");
      }
    } catch {
      setError("Could not reach the server");
    } finally {
      setCreating(false);
    }
  }

  async function handleAddMember(orgId: string, person: AppUser) {
    setError("");
    // authUserId comes from the central list, so the row links immediately
    // instead of waiting to be matched by email on first sign-in.
    const result = await addMember(orgId, {
      email: person.email,
      name: person.name,
      authUserId: person.user_id,
    });
    if (result.status !== "success") {
      setError(result.message || "Could not add that person");
      return;
    }
    // Refresh both: the roster, and the central list's "already a member" marks.
    setAppUsers((rows) =>
      rows.map((row) =>
        row.user_id === person.user_id
          ? { ...row, organization: { id: orgId, name: "", slug: "" }, memberId: result.member?.id ?? null }
          : row
      )
    );
    await Promise.all([loadMembers(orgId), reloadOrgs()]);
  }

  async function handlePatchMember(orgId: string, id: string, patch: Parameters<typeof updateMember>[1]) {
    setError("");
    const result = await updateMember(id, patch);
    if (result.status === "success" && result.member) {
      setMembers((current) => ({
        ...current,
        [orgId]: (current[orgId] ?? []).map((row) => (row.id === id ? result.member! : row)),
      }));
      // The role label feeds the ADMINS count in the header row.
      if (patch.role !== undefined) await reloadOrgs();
    } else {
      setError(result.message || "Could not save that change");
    }
  }

  async function handleRemoveMember(orgId: string, member: Member) {
    setError("");
    const result = await deleteMember(member.id);
    if (result.status !== "success") {
      setError(result.message || "Could not remove that person");
      return;
    }
    setAppUsers((rows) =>
      rows.map((row) => (row.email === member.email ? { ...row, organization: null, memberId: null } : row))
    );
    await Promise.all([loadMembers(orgId), reloadOrgs()]);
  }

  async function handleMoved(fromId: string, toId: string) {
    setMoving(null);
    // The central list says who is where, so it is read again next time.
    setAppUsers([]);
    await Promise.all([loadMembers(fromId), loadMembers(toId), reloadOrgs()]);
  }

  async function handleDeleteOrg(org: Organization) {
    setError("");
    const result = await deleteOrganization(org.id);
    if (result.status !== "success") {
      setError(result.message || "Could not delete that organization");
      return;
    }
    setConfirmDelete(null);
    if (openId === org.id) setOpenId(null);
    // Its people were removed with it, so their central rows are free again.
    setAppUsers([]);
    await reloadOrgs();
  }

  async function changeTimezone(org: Organization, timezone: string) {
    setOrganizations((rows) => rows.map((row) => (row.id === org.id ? { ...row, timezone } : row)));
    const result = await updateOrganization(org.id, { timezone });
    if (result.status !== "success") setError(result.message || "Could not change that timezone");
    await reloadOrgs();
  }

  async function toggleStatus(org: Organization) {
    const next = org.status === "suspended" ? "active" : "suspended";
    setOrganizations((rows) => rows.map((row) => (row.id === org.id ? { ...row, status: next } : row)));
    const result = await updateOrganization(org.id, { status: next });
    if (result.status !== "success") setError(result.message || "Could not update that organization");
    await reloadOrgs();
  }

  async function copyEmails(org: Organization) {
    setError("");
    try {
      const text = fetchPeople(org.id).then(
        (people) => new Blob([people.map((member) => member.email).join(", ")], { type: "text/plain" })
      );
      // The promise goes inside ClipboardItem so the click still counts once the list arrives (Safari needs this).
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      setCopiedId(org.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      setError("Couldn't copy the emails");
    }
  }

  async function downloadMembers(org: Organization) {
    setError("");
    try {
      const people = await fetchPeople(org.id);
      const XLSX = await import("xlsx");
      const sheet = XLSX.utils.aoa_to_sheet([
        ["Name", "Email", "Role", "Status"],
        ...people.map((member) => [member.name ?? "", member.email, member.role, member.status]),
      ]);
      sheet["!cols"] = [{ wch: 28 }, { wch: 40 }, { wch: 10 }, { wch: 10 }];
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "Members");
      XLSX.writeFile(book, `${org.slug}-members.xlsx`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't download the list");
    }
  }

  const orgNeedle = orgQuery.trim().toLowerCase();
  const orgFiltering = Boolean(orgNeedle || orgStatuses.length);
  const visibleOrgs = organizations.filter(
    (org) =>
      (orgStatuses.length === 0 || orgStatuses.includes(org.status)) &&
      (!orgNeedle || `${org.name} ${org.slug}`.toLowerCase().includes(orgNeedle))
  );

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-6xl space-y-5">
        {showNew && (
          <form
            onSubmit={handleCreate}
            className="flex flex-col gap-2 rounded-xl border border-gold/20 bg-surface-raised/60 p-3 sm:flex-row"
          >
            <input
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="Organization name"
              aria-label="New organization name"
              autoFocus
              className="flex-1 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-sm text-cream placeholder:text-faint outline-none focus:border-gold/40"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-gold/30 bg-gold/15 px-3.5 py-2 text-xs font-semibold text-gold transition-colors hover:bg-gold/25 disabled:opacity-50"
            >
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Create
            </button>
          </form>
        )}

        <ErrorBanner message={error} />

        {loading ? (
          <p className="flex items-center gap-2 text-sm text-faint">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </p>
        ) : organizations.length === 0 ? (
          <div className="flex items-center gap-3">
            <p className="text-sm text-muted">No organizations yet.</p>
            <button
                onClick={() => setShowNew((value) => !value)}
                className="flex h-[30px] shrink-0 items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/15 px-3 text-[11px] font-semibold text-gold transition-colors hover:bg-gold/25"
              >
                <Plus size={13} /> New organization
              </button>
          </div>
        ) : (
          <div>
          <TableFilterBar
            query={orgQuery}
            onQuery={setOrgQuery}
            placeholder="Search organizations"
            onReset={() => {
              setOrgQuery("");
              setOrgStatuses([]);
            }}
            canReset={orgFiltering}
            count={`${orgFiltering ? `${visibleOrgs.length}/` : ""}${organizations.length} orgs`}
            trailing={
              <>
              <button
                onClick={() => setSendingUpdate("open")}
                className="flex h-[30px] shrink-0 items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/15 px-3 text-[11px] font-semibold text-gold transition-colors hover:bg-gold/25"
              >
                <Mail size={13} /> <span className="hidden sm:inline">Send update</span>
              </button>
              <button
                onClick={() => setShowNew((value) => !value)}
                className="flex h-[30px] shrink-0 items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/15 px-3 text-[11px] font-semibold text-gold transition-colors hover:bg-gold/25"
              >
                <Plus size={13} /> <span className="hidden sm:inline">New organization</span>
              </button>
              </>
            }
          >
            <FilterChecklist
              label="Filter by status"
              emptyLabel="Any status"
              icon={<Activity size={13} />}
              values={orgStatuses}
              onChange={setOrgStatuses}
              options={ORG_STATUS_OPTIONS}
            />
          </TableFilterBar>
          <div className={cn(TABLE_FRAME, "rounded-t-none")}>
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr className={HEAD_ROW}>
                  <th className={cn(CELL, "w-10")} />
                  <th className={CELL}>Organization</th>
                  <th className={CELL}>Slug</th>
                  <th className={CELL}>Status</th>
                  <th className={CELL} title="When a new day starts for daily credit allowances">Timezone</th>
                  <th className={cn(CELL, "text-center")}>Admins</th>
                  <th className={cn(CELL, "text-center")}>Users</th>
                  <th className={cn(CELL, "text-center")}>Credits</th>
                  <th className={cn(CELL, "text-right")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleOrgs.length === 0 && (
                  <tr>
                    <td colSpan={9} className={cn(CELL, "text-center text-faint")}>
                      No organizations match these filters.
                    </td>
                  </tr>
                )}
                {visibleOrgs.map((org) => {
                  const isOpen = openId === org.id;
                  return (
                    // Keyed on the fragment: the row and its detail row are one list item.
                    <Fragment key={org.id}>
                      <tr
                        className="cursor-pointer border-t border-white/5 transition-colors hover:bg-white/[0.03]"
                        onClick={() => toggleOpen(org.id)}
                      >
                        <td className={cn(CELL, "text-faint")}>
                          {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </td>
                        <td className={cn(CELL, "font-medium text-cream")}>{org.name}</td>
                        <td className={cn(CELL, "text-muted")}>/{org.slug}</td>
                        <td className={CELL}>
                          <span
                            className={cn(
                              "rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                              STATUS_TONE[org.status]
                            )}
                          >
                            {org.status}
                          </span>
                        </td>
                        <td className={CELL} onClick={(event) => event.stopPropagation()}>
                          <Select
                            value={org.timezone}
                            options={timezoneOptions(org.timezone)}
                            onChange={(zone) => changeTimezone(org, zone)}
                            title="When a new day starts for this organization's daily credit allowances"
                            searchPlaceholder="Search timezones…"
                            className="max-w-[150px] rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[11px] text-cream focus:border-gold/30 focus:outline-none"
                          />
                        </td>
                        <td className={cn(CELL, "text-center tabular-nums text-cream")}>{org.adminCount}</td>
                        <td className={cn(CELL, "text-center tabular-nums text-cream")}>{org.memberCount}</td>
                        {/* The whole organization's credit, with the frozen
                            portion named on hover: a figure that looks low
                            is often just work in progress. The + grants to
                            the pool without leaving the page. */}
                        <td className={cn(CELL, "text-center")} onClick={(event) => event.stopPropagation()}>
                          {/* Remaining on top — the pool plus every member's
                              unspent balance — and what was given beneath it.
                              The pair opens the grant history. */}
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setHistoryFor(org)}
                              title={
                                `${org.credits.poolAvailable.toLocaleString()} available in the pool · ` +
                                `${org.credits.balance.toLocaleString()} still unspent, members included · ` +
                                `${org.credits.given.toLocaleString()} given in total · ` +
                                `${org.credits.reserved.toLocaleString()} frozen by runs in progress — click for the grant history`
                              }
                              className="flex flex-col items-end rounded px-1 leading-tight transition-colors hover:bg-gold/[0.06]"
                            >
                              {/* The same "Available" the organization sees on
                                  its own Credits page: the pool, less frozen. */}
                              <span
                                className={cn(
                                  "text-[14px] font-semibold tabular-nums",
                                  org.credits.poolAvailable === 0 ? "text-error" : "text-cream"
                                )}
                              >
                                {org.credits.poolAvailable.toLocaleString()}
                              </span>
                              {/* Beneath, small: still unspent — the pool plus every
                                  member's balance. The total given is in the hover
                                  text and the grant history. */}
                              <span className="text-[10px] text-faint tabular-nums">
                                {org.credits.balance.toLocaleString()}
                              </span>
                            </button>
                            <button
                              onClick={() => setGrantTarget({ orgId: org.id, orgName: org.name, userId: null, holder: `the ${org.name} pool` })}
                              title={`Grant credits to the ${org.name} pool`}
                              className="rounded-full border border-gold/30 p-0.5 text-gold/80 transition-colors hover:bg-gold/10 hover:text-gold"
                            >
                              <Plus size={11} />
                            </button>
                          </div>
                        </td>
                        <td className={cn(CELL, "text-right")}>
                          {/* Row clicks expand, so every button here stops propagation. */}
                          <div
                            className="inline-flex items-center gap-1"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <button
                              onClick={() => openAddPanel(org.id)}
                              title="Add a member"
                              className="rounded border border-white/10 p-1.5 text-muted transition-colors hover:bg-white/[0.07] hover:text-cream"
                            >
                              <UserPlus size={13} />
                            </button>

                            {/* A menu of actions on the house dropdown: nothing stays selected. */}
                            <Select
                              value=""
                              options={EXPORT_OPTIONS}
                              onChange={(action) => (action === "copy" ? copyEmails(org) : downloadMembers(org))}
                              disabled={org.memberCount === 0}
                              title="Export member emails"
                              ariaLabel={`Export ${org.name} member emails`}
                              icon={copiedId === org.id ? <Check size={13} className="text-success" /> : <FileDown size={14} />}
                              // An icon button like its neighbours: the dropdown's arrow and icon fade are turned off.
                              className="gap-0 rounded border border-white/10 p-1.5 text-muted transition-colors hover:bg-white/[0.07] hover:text-cream disabled:opacity-40 [&>span]:opacity-100 [&>svg]:hidden"
                            />

                            <button
                              onClick={() => toggleStatus(org)}
                              className="rounded border border-white/10 px-2 py-1 text-[10px] text-muted transition-colors hover:bg-white/[0.07] hover:text-cream"
                            >
                              {org.status === "suspended" ? "Reactivate" : "Suspend"}
                            </button>

                            {confirmDelete === org.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  onClick={() => handleDeleteOrg(org)}
                                  className="rounded border border-error/40 bg-error/15 px-2 py-1 text-[10px] font-semibold text-error"
                                >
                                  Delete {org.memberCount > 0 && `+ ${org.memberCount}`}
                                </button>
                                <button
                                  onClick={() => setConfirmDelete(null)}
                                  className="rounded border border-white/10 px-2 py-1 text-[10px] text-muted hover:text-cream"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <button
                                onClick={() => setConfirmDelete(org.id)}
                                title="Delete this organization"
                                className="rounded border border-error/20 p-1.5 text-error/70 transition-colors hover:bg-error/10 hover:text-error"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="border-t border-white/5">
                          <td colSpan={9} className="bg-surface-deep/30 px-4 py-4">
                            <div className="space-y-3">
                              {loadingMembers && !members[org.id] ? (
                                <p className="flex items-center gap-2 text-[12px] text-faint">
                                  <Loader2 size={12} className="animate-spin" /> Loading members…
                                </p>
                              ) : (
                                // The same search and filters as the Credits
                                // page, joined to the top of the table.
                                <div className="[&>*:nth-child(2)]:rounded-t-none">
                                {memberFilter.bar(members[org.id] ?? [])}
                                <MemberRows
                                  members={members[org.id] ?? []}
                                  visible={memberFilter.matches}
                                  groups={groups}
                                  onPatch={(id, patch) => handlePatchMember(org.id, id, patch)}
                                  onRemove={(member) => handleRemoveMember(org.id, member)}
                                  onMove={organizations.length > 1 ? (member) => setMoving({ orgId: org.id, member }) : undefined}
                                  onGrantCredits={(member) =>
                                    setGrantTarget({
                                      orgId: org.id,
                                      orgName: org.name,
                                      userId: member.id,
                                      holder: member.name || member.email,
                                    })
                                  }
                                  onSendUpdate={(member) => setSendingUpdate({ orgId: org.id, member })}
                                  dailyAllowance={{ tenantId: org.id, onSaved: () => loadMembers(org.id) }}
                                />
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </div>

      {addingTo && (() => {
        const org = organizations.find((row) => row.id === addingTo);
        if (!org) return null;
        return (
          <Modal onClose={() => setAddingTo(null)}>
            <AddMemberPanel
              orgId={org.id}
              orgName={org.name}
              appUsers={appUsers}
              loading={centralLoading}
              error={centralError}
              onAdd={(person) => handleAddMember(org.id, person)}
              onMoved={(fromId) => {
                setAddingTo(null);
                handleMoved(fromId, org.id);
              }}
              onClose={() => setAddingTo(null)}
            />
          </Modal>
        );
      })()}

      {moving && (
        <Modal onClose={() => setMoving(null)}>
          <MoveMemberPanel
            member={moving.member}
            organizations={organizations.filter((org) => org.id !== moving.orgId)}
            onMoved={(toId) => handleMoved(moving.orgId, toId)}
            onClose={() => setMoving(null)}
          />
        </Modal>
      )}

      {sendingUpdate && (
        <SendUpdateDialog
          organizations={organizations}
          person={sendingUpdate === "open" ? undefined : sendingUpdate}
          onClose={() => setSendingUpdate(null)}
        />
      )}

      {historyFor && (
        <GrantHistory
          tenantId={historyFor.id}
          orgName={historyFor.name}
          remaining={historyFor.credits.balance}
          given={historyFor.credits.given}
          onClose={() => setHistoryFor(null)}
        />
      )}

      {grantTarget && (
        <Modal onClose={() => !granting && setGrantTarget(null)}>
          <GrantPanel
            holder={grantTarget.holder}
            toPool={grantTarget.userId === null}
            busy={granting}
            onGrant={submitGrant}
            onClose={() => setGrantTarget(null)}
          />
        </Modal>
      )}
    </div>
  );
}

/** The grant box — presets over a digits-only field (see `CreditAmountPicker`). */
function GrantPanel({
  holder,
  toPool,
  busy,
  onGrant,
  onClose,
}: {
  holder: string;
  toPool: boolean;
  busy: boolean;
  onGrant: (amount: number) => void;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(5000);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (amount > 0 && !busy) onGrant(amount);
      }}
      className="space-y-4 p-5"
    >
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-cream">Grant credits</h2>
        <p className="text-[11px] leading-relaxed text-muted">
          To <span className="text-cream">{holder}</span>.{" "}
          {toPool
            ? "The pool is the organization's own balance — nothing spends from it yet, so this does not let anyone generate."
            : "They can spend this immediately."}
        </p>
      </div>

      <CreditAmountPicker amount={amount} onChange={setAmount} />

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="min-h-8 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-cream transition-colors hover:border-white/20 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || amount <= 0}
          className="flex min-h-8 items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/10 px-3 py-1.5 text-xs font-medium text-gold transition-colors hover:bg-gold/15 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy && <Loader2 size={12} className="animate-spin" />}
          Grant {amount > 0 ? amount.toLocaleString() : ""}
        </button>
      </div>
    </form>
  );
}
