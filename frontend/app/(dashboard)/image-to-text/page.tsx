"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ErrorBanner, OpeningRun, RunButton } from "@/components/studio/ToolChrome";
import Image from "next/image";
import { Check, Copy, Loader2, ScanText, X } from "lucide-react";
import { JobProgressBar } from "@/components/studio/JobProgressBar";
import { ToolHeader } from "@/components/studio/ToolHeader";
import { ReadOnlyChatNotice } from "@/components/studio/ReadOnlyChatNotice";
import { SinglePhotoUpload } from "@/components/studio/SinglePhotoUpload";
import { fetchConversationForTool, imageToText } from "@/lib/api";
import { compressImage, makeThumbnail } from "@/lib/image";
import { useQueuedRun, type RunStatus } from "@/lib/useQueuedRun";
import { failureMessage } from "@/lib/useSettledJob";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";

const PERMISSION = "tool.image_to_text.run";

/**
 * Image to Text: a photograph read back as the prompt that would recreate it.
 *
 * The one tool here with no refine loop, so it doesn't use the shared
 * generate-then-refine workspace — the answer is a description, and a
 * follow-up would be a fresh reading of the same photo rather than an edit
 * of the last one. What it does share is the queue: the run is followed
 * through `useQueuedRun`, so closing the tab doesn't lose the answer.
 */
export default function ImageToTextPage() {
  const { user } = useAuth();

  const [photo, setPhoto] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [status, setStatus] = useState<RunStatus>("idle");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  /** A colleague's read (or the viewer's own, reopened) opened to look back at — no composer, no re-run. */
  const [readOnly, setReadOnly] = useState<{ ownerName: string | null } | null>(null);

  const searchParams = useSearchParams();
  /** A reading from the url still loading: a loader rather than the empty upload. Cleared once it lands or fails. */
  const [resuming, setResuming] = useState(() => Boolean(searchParams.get("conversationId")));

  // Arriving from History with ?conversationId=... reopens that reading
  // instead of starting blank — fetched once per id, since the id never
  // changes for the life of this page.
  useEffect(() => {
    const resumeId = searchParams.get("conversationId");
    if (!resumeId) return;

    let cancelled = false;
    (async () => {
      const thread = await fetchConversationForTool(resumeId, "image_to_text");
      if (cancelled) return;
      setResuming(false);
      if (!thread) return;

      const turn = thread.generations[thread.generations.length - 1];
      setReadOnly({ ownerName: thread.ownerName });
      setPhoto(turn.inputAssets[0]?.url ?? null);
      setPrompt(turn.text || "");
      setStatus("done");
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resumes once for this page's lifetime; re-running on searchParams identity changes would refetch on every unrelated navigation
  }, []);

  const run = useQueuedRun({
    setStatus,
    setError,
    onSettled: (settled) => {
      const text = settled.status === "completed" ? (settled.result?.text ?? "") : "";
      if (text) {
        setPrompt(text);
        setStatus("done");
        return;
      }

      setStatus("failed");
      setError(
        settled.status === "completed"
          ? "The model returned no description"
          : failureMessage(settled, "Could not read that photo")
      );
    },
  });
  const { job } = run;

  // Resets itself after a moment so the button can be used again without
  // the tick getting stuck on.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Image to Text" />;
  }
  if (resuming) return <OpeningRun hint="Loading the photo and what was read from it" />;

  async function accept(file: File | undefined) {
    if (!file) return;
    try {
      setPhoto(await compressImage(file));
      setPrompt("");
      setStatus("idle");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that file");
    }
  }

  async function handleRead() {
    if (!photo) return;
    setPrompt("");
    await run.start(
      async () => imageToText({ image: photo, preview: await makeThumbnail(photo) }),
      "Could not queue this analysis"
    );
  }

  function reset() {
    run.reset();
    setPhoto(null);
    setPrompt("");
    setReadOnly(null);
  }

  const reading = status === "running";

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      {status !== "idle" && <ToolHeader onReset={reset} resetLabel="New photo" />}
      <ErrorBanner message={error} />
      {readOnly && (
        <div className="px-4 pt-4 md:px-8 md:pt-6">
          <ReadOnlyChatNotice ownerName={readOnly.ownerName} />
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            {photo ? (
              <div className="relative overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
                <div className="relative aspect-[4/3] w-full">
                  <Image src={photo} alt="Photo to describe" fill sizes="(max-width: 1024px) 100vw, 480px" className="object-contain" />
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setPhoto(null)}
                    aria-label="Remove photo"
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white/85 backdrop-blur-sm transition-colors hover:bg-black/75"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ) : (
              <SinglePhotoUpload
                hint="It is read as a gemologist would — stone counts, settings, metal, lighting."
                onFile={accept}
              />
            )}

            {!readOnly && (
              <RunButton
                onClick={handleRead}
                disabled={!photo || reading}
                icon={reading ? <Loader2 size={14} className="animate-spin" /> : <ScanText size={14} />}
              >
                {reading ? "Reading the photo…" : "Describe this piece"}
              </RunButton>
            )}

            {reading && job && (
              <div className="space-y-1.5">
                <JobProgressBar percent={job.progress} />
                <p className="text-[11px] text-faint">{job.phase === "saving" ? "Saving…" : "Reading the photo…"}</p>
              </div>
            )}
          </div>

          <div className="flex min-h-64 flex-col rounded-xl border border-white/[0.08] bg-surface-raised">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-cream">Generation prompt</p>
              {prompt && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(prompt);
                    setCopied(true);
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-white/[0.14] hover:text-cream"
                >
                  {copied ? <Check size={11} /> : <Copy size={11} />}
                  {copied ? "Copied" : "Copy"}
                </button>
              )}
            </div>

            {/* Editable on purpose: this is a prompt to paste into another
                tool, and the first thing anyone does with one is adjust it. */}
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              readOnly={reading || Boolean(readOnly)}
              placeholder={reading ? "Reading…" : "The description will appear here."}
              className="min-h-64 flex-1 resize-none bg-transparent px-3 py-3 text-[13px] leading-relaxed text-cream placeholder:text-faint focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
