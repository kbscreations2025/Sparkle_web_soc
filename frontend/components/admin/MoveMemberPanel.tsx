"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { moveMember, type Member, type MovePreview, type Organization } from "@/lib/api";

/** Moving one person, with their work, to another organization: pick it, read what goes, then confirm. */
export function MoveMemberPanel({
  member,
  organizations,
  onMoved,
  onClose,
}: {
  member: Pick<Member, "id" | "name" | "email">;
  /** Where they can go. With only one, it is chosen and previewed straight away. */
  organizations: Organization[];
  onMoved: (organizationId: string) => void;
  onClose: () => void;
}) {
  const [target, setTarget] = useState("");
  const [preview, setPreview] = useState<MovePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = member.name || member.email;
  const only = organizations.length === 1 ? organizations[0].id : "";

  useEffect(() => {
    if (only) pick(only);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per person and destination
  }, [only, member.id]);

  async function ask(organizationId: string, dryRun: boolean) {
    setBusy(true);
    setError("");
    const result = await moveMember(member.id, organizationId, dryRun);
    setBusy(false);
    if (result.status !== "success" || !result.summary) return setError(result.message || "Could not move them");
    if (dryRun) setPreview(result.summary);
    else onMoved(organizationId);
  }

  function pick(organizationId: string) {
    setTarget(organizationId);
    setPreview(null);
    if (organizationId) ask(organizationId, true);
  }

  return (
    <div className="space-y-3 rounded-xl border border-gold/20 bg-surface-deep/50 p-4 text-[12px] text-cream">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium">Move {name} to another organization</p>
        <button onClick={onClose} disabled={busy} className="rounded border border-white/10 px-2 py-1 text-[11px] text-muted hover:text-cream">
          Close
        </button>
      </div>

      <select
        value={target}
        onChange={(event) => pick(event.target.value)}
        disabled={busy}
        aria-label="Move to"
        className="w-full rounded-lg border border-white/10 bg-surface-raised px-2.5 py-2 outline-none focus:border-gold/40"
      >
        <option value="">Choose an organization…</option>
        {organizations.map((org) => (
          <option key={org.id} value={org.id}>
            {org.name}
          </option>
        ))}
      </select>

      {preview && (
        <div className="space-y-2">
          <p>
            Goes with them:{" "}
            {Object.entries(preview.moves)
              .filter(([, count]) => count > 0)
              .map(([label, count]) => `${count.toLocaleString()} ${label}`)
              .join(", ") || "nothing yet, they have no work"}
            .
          </p>
          <ul className="list-disc space-y-1 pl-4 text-[11px] text-faint">
            <li>Their sign-in and permissions stay as they are. They will be signed out once.</li>
            <li>
              {preview.creditsReturned.toLocaleString()} unused credits go back to the old organization&apos;s pool.
              {preview.dailyAllowance === null
                ? ` Give them new credits from ${preview.to}.`
                : ` Their daily ${preview.dailyAllowance.toLocaleString()} restarts from ${preview.to}'s pool, if it has enough.`}
            </li>
            <li>Colleagues in the old organization will no longer see their results.</li>
            <li>AI keys and custom words belong to the organization, so {preview.to} needs its own.</li>
          </ul>
          <button
            onClick={() => ask(target, false)}
            disabled={busy}
            className="rounded-lg border border-gold/30 bg-gold/10 px-3 py-1.5 font-semibold text-gold hover:bg-gold/20 disabled:opacity-50"
          >
            Move {name} to {preview.to}
          </button>
        </div>
      )}

      {busy && (
        <p className="flex items-center gap-2 text-faint">
          <Loader2 size={12} className="animate-spin" /> {preview ? "Moving…" : "Checking…"}
        </p>
      )}
      {error && <p className="text-red-500">{error}</p>}
    </div>
  );
}
