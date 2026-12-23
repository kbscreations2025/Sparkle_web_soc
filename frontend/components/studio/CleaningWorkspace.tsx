"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorBanner, OpeningRun } from "./ToolChrome";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import { Loader2, PenLine, Sparkles, Wand2 } from "lucide-react";
import { UploadZone, type UploadItem } from "@/components/studio/UploadZone";
import { GenerationStage } from "@/components/studio/GenerationStage";
import { ChatMessages } from "@/components/studio/ChatMessages";
import { ThumbImage } from "@/components/studio/ThumbImage";
import { ChatInputBar } from "@/components/studio/ChatInputBar";
import { ReadOnlyChatNotice } from "@/components/studio/ReadOnlyChatNotice";
import { StudioSplitLayout } from "@/components/studio/StudioSplitLayout";
import { AnnotationOverlay } from "@/components/studio/AnnotationOverlay";
import { PromptCard } from "@/components/studio/PromptCard";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { AnnotationLayer } from "@/components/studio/AnnotationLayer";
import { ToolHeader } from "@/components/studio/ToolHeader";
import { turnImages, type ChatMsg } from "@/components/studio/chat";
import {
  cleanImage,
  checkCleaningDuplicates,
  refineImage,
  fetchConversation,
  fetchConversationForTool,
  resolveModelId,
  toModelOptions,
  DESIGN_NO_MAX,
  type CleaningDuplicate,
} from "@/lib/api";
import { fingerprintDataUrl, fingerprintFile } from "@/lib/fingerprint";
import { libraryOriginOf } from "@/lib/library";
import { workspacePathFor } from "@/lib/nav";
import { ConfirmDialog } from "@/components/studio/ConfirmDialog";
import { compressImage, makeThumbnail, toEditableImage, editPreview } from "@/lib/image";
import { useAttachments } from "@/lib/useAttachments";
import { useCreditGuard } from "@/lib/credit-guard";
import { useJobs } from "@/lib/jobs-context";
import { failureMessage } from "@/lib/useSettledJob";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "./ToolAccessNotice";
import { cn } from "@/lib/utils";

const CLEANING_PERMISSION = "tool.cleaning.run";

/** One-click fixes people ask for most on a cleaning result. */
const REFINE_SUGGESTIONS = [
  "Make background pure white",
  "Increase diamond brightness",
  "Remove background shadow",
  "Add more sparkle to stones",
];

/** One uploaded photo, its result, and the chat thread of refinements on it. */
type Job = {
  id: string;
  name: string;
  original: string;
  /** Latest cleaned version. Replaced by each refinement. */
  cleaned: string | null;
  /**
   * A small preview of the run in flight, pushed the moment the model answers
   * and before the full image has been stored.
   *
   * Kept apart from `cleaned` on purpose: `cleaned` is what a refinement is
   * sent, and that must always be the full-resolution image, never the
   * downscaled stand-in shown while waiting.
   */
  preview?: string | null;
  status: "queued" | "running" | "done" | "failed";
  error?: string;
  conversationId?: string | null;
  generationId?: string | null;
  history: ChatMsg[];
  /**
   * A colleague's thread reopened from History to read. Per photo, not per
   * page: the viewer can still upload and clean their own alongside it.
   */
  readOnly?: { ownerName: string | null };
};

/**
 * A photo waiting in the upload box, with its fingerprints: the original
 * file's and the resized upload's. Either can be null where the browser
 * couldn't hash (an insecure origin) — that photo just isn't checked.
 * `fromLibrary` marks one picked from the library rather than the disk.
 */
type CleaningUpload = UploadItem & {
  sourceChecksum: string | null;
  checksum: string | null;
  fromLibrary?: boolean;
  /**
   * The design number this photo suggests: its file name, or — for a library
   * pick, whose name was made up — the number its earlier cleaning was saved
   * under. Null when neither says anything.
   */
  designNo?: string | null;
};

/** The first turn of a cleaning thread: the instruction, with the photo it was about. */
function openingTurn(id: string, original: string, content: string): ChatMsg {
  return { id, role: "user", content, image: original || undefined };
}

/** Names a browser gives a pasted or unnamed image — not a design code. */
const GENERIC_FILE_NAMES = /^(image|blob|untitled|pasted.*|screenshot.*|img_?\d*)$/i;

/**
 * The design number a photo's own file name stands for — "R-1203.jpg" is
 * R-1203 — so photos named by their design code are searchable in History
 * without typing it. Null for a pasted image or a pick from the library, whose
 * names were made up and say nothing about the design.
 */
function designNoFromFileName(item: CleaningUpload): string | null {
  if (item.fromLibrary) return null;
  const stem = item.name.replace(/\.[^.]+$/, "").trim();
  if (!stem || GENERIC_FILE_NAMES.test(stem)) return null;
  return stem.slice(0, DESIGN_NO_MAX);
}

type ModelOption = { id: string; label: string; quality: string; qualities?: readonly string[]; description: string; badge?: string };

/**
 * The changes asked for on almost every photo, filled into the "Changes" box
 * on the pages that pass it as `defaultNotes`, so they needn't be retyped.
 */
// Stamps are the "Remove engravings, hallmarks & brand stamps" box's job now —
// left in here too, unticking the box would change nothing.
export const DEFAULT_CLEANING_NOTES =
  "High resolution image with white background And diamond make it Sharp & diamond yellow tone remove & metal more shine & add Shadow";

/**
 * The Image Cleaning workspace: upload, clean, then refine in chat. Shared by
 * every cleaning-flavoured tool page — Default, New Cleaning, and any future
 * mode built the same way — parametrized only by which model(s) it offers and
 * which built-in prompt it falls back to, so a preset page is a different
 * `modelOptions`/`defaultModel`/`promptVariant`, not a different copy of this
 * component. The prompt text itself is never a prop, only that variant key:
 * the backend still builds every cleaning instruction, from `customPrompt` or
 * whichever built-in prompt the key names (see backend/src/jobs/cleaning.js).
 */
export function CleaningWorkspace<TModel extends string>({
  modelOptions,
  defaultModel,
  promptVariant = "default",
  defaultNotes = "",
  maxImages,
}: {
  modelOptions: readonly (ModelOption & { id: TModel })[];
  defaultModel: TModel;
  /** Which built-in prompt "Default" instructions resolve to — see above. */
  promptVariant?: "default" | "new" | "shank" | "studio";
  /** What the "Changes" box starts filled with — the person can edit or clear it. */
  defaultNotes?: string;
  /** How many photos one run takes — unset is a batch of any size. */
  maxImages?: number;
}) {
  const { user } = useAuth();

  const [items, setItems] = useState<CleaningUpload[]>([]);
  /** Photos from the latest drop that were cleaned before, waiting on the person's answer. */
  const [duplicates, setDuplicates] = useState<{
    added: CleaningUpload[];
    flagged: { item: CleaningUpload; inBatch: string | null; earlier: CleaningDuplicate | null }[];
  } | null>(null);
  const [model, setModel] = useState<TModel>(defaultModel);
  /** The size picked for this model; null runs at its best (the first it offers). A new model clears it. */
  const [pickedQuality, setPickedQuality] = useState<string | null>(null);
  const sizes = modelOptions.find((option) => option.id === model)?.qualities ?? [];
  const quality = pickedQuality && sizes.includes(pickedQuality) ? pickedQuality : undefined;
  const [useCustomPrompt, setUseCustomPrompt] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  /**
   * Optional extras for "Default": added on top of the built-in retouch
   * instructions rather than replacing them, unlike "Write my own".
   */
  const [extraNotes, setExtraNotes] = useState(defaultNotes);
  /** Engravings, hallmarks and brand stamps come off unless this is unticked. */
  const [removeMarkings, setRemoveMarkings] = useState(true);
  /** Optional — labels every photo in this run so History can find them by it. */
  const [designNo, setDesignNo] = useState("");
  /**
   * The value the field was filled with from a photo's file name, so a run
   * can tell an untouched auto-fill from something the person typed: left as
   * filled, each photo in a batch is labelled with its own file name.
   */
  const autoDesignNo = useRef<string | null>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [refining, setRefining] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  // A past result the user clicked in the thread — shown on the stage without
  // losing the job's actual `cleaned` value underneath it.
  const [selectedView, setSelectedView] = useState<string | null>(null);

  const attach = useAttachments({ onError: setError });
  const { referenceImages, setReferenceImages, annotatedPhoto, setAnnotatedPhoto, annotating, setAnnotating } = attach;

  const searchParams = useSearchParams();
  const modelOptionsForInput = toModelOptions(modelOptions);

  // Renamed: `jobs` in this component is the photos on screen, not the queue.
  const { jobs: queueJobs, track } = useJobs();
  const creditGuard = useCreditGuard();
  /**
   * Which queued job belongs to which photo on screen.
   *
   * A ref, not state: this is bookkeeping the render doesn't read, and putting
   * it in state would re-run the resolver effect on every write it makes.
   */
  const pendingJobs = useRef<Record<string, { kind: "generate" | "refine"; localJobId: string }>>({});

  /**
   * Arriving with ?conversationId=... resumes that thread instead of starting
   * a fresh upload — from History, or from the queue rail.
   *
   * Keyed on the id itself rather than on mount. Landing here from another
   * route remounts the component, but clicking a queue row while already on
   * this page only swaps the query string, and Next reuses the component for
   * that — so an effect that ran once per mount would change the url and load
   * nothing. Depending on the extracted string (not the `searchParams` object,
   * whose identity churns on unrelated navigations) re-runs exactly when the
   * conversation actually changes.
   */
  const resumeConversationId = searchParams.get("conversationId");
  /** The chat asked for in the url that has finished loading (or failed to). Until then a loader shows, not a flash of the empty page. */
  const [resumedId, setResumedId] = useState<string | null>(null);
  const resuming = Boolean(resumeConversationId) && resumedId !== resumeConversationId;

  useEffect(() => {
    const conversationId = resumeConversationId;
    if (!conversationId) return;

    let cancelled = false;
    (async () => {
      const thread = await fetchConversationForTool(conversationId, "cleaning");
      if (cancelled) return;
      // Loaded, or failed to: either way the loader steps aside (a failure leaves the empty page, as before).
      setResumedId(conversationId);
      if (!thread) return;
      const { generations } = thread;
      const readOnly = thread.readOnly ? { ownerName: thread.ownerName } : undefined;

      const [first] = generations;
      const original = first.inputAssets.find((a) => a.role === "uploaded")?.url ?? first.inputAssets[0]?.url ?? "";
      const last = generations[generations.length - 1];
      const cleaned = last.outputAssets[0]?.url ?? null;

      // The full thread, from the very first clean through every refinement —
      // not just the follow-ups — so resuming reads like the conversation
      // actually happened, not like it started mid-way through.
      const history: ChatMsg[] = generations.flatMap((turn, index) => [
        index === 0
          ? openingTurn(`${turn.id}-user`, original, turn.userPrompt || "Clean this image")
          : {
              id: `${turn.id}-user`,
              role: "user" as const,
              content: turn.userPrompt || "Refine this",
              // The version this refinement worked on, plus its references.
              ...turnImages(turn.inputAssets),
            },
        { id: `${turn.id}-assistant`, role: "assistant" as const, content: "Updated", image: turn.outputAssets[0]?.url },
      ]);

      setJobs([
        {
          id: conversationId,
          name: readOnly ? `${readOnly.ownerName || "Colleague"}'s photo` : "Resumed photo",
          original,
          cleaned,
          status: "done",
          conversationId,
          generationId: last.id,
          history,
          readOnly,
        },
      ]);
      setSelectedId(conversationId);
      const resumedModel = resolveModelId(modelOptions, last.model);
      if (resumedModel) setModel(resumedModel);

      // The stage keeps the stored url. A refine sends it as a reference the
      // backend fetches itself (see toEditableImage), so nothing is
      // downloaded here just because a thread was opened.
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the conversation id is the only input that should trigger a re-resume; modelOptions/updateJob are stable per render and listing them would refetch the thread for unrelated reasons
  }, [resumeConversationId]);

  /**
   * Turns finished queue jobs back into what's on screen.
   *
   * The work now completes somewhere else entirely, so this is the seam where
   * it comes home: a job this page queued settles, and the photo it belongs to
   * gets its result — whether that took two seconds or outlived a navigation.
   *
   * `updateJob`/`appendMessage` are hoisted function declarations further down;
   * this only runs after render, so they exist by the time it does.
   */
  useEffect(() => {
    for (const queueJob of queueJobs) {
      const pending = pendingJobs.current[queueJob.id];
      if (!pending) continue;

      // Shown while the rest of the run finishes, so the wait ends when the
      // model answers rather than when the upload does.
      if (queueJob.status === "running" && queueJob.partials?.length) {
        updateJob(pending.localJobId, { preview: queueJob.partials[queueJob.partials.length - 1] });
      }

      if (queueJob.status === "completed" && queueJob.result) {
        delete pendingJobs.current[queueJob.id];
        const { outputUrl, conversationId, generationId, intentLabel } = queueJob.result;

        if (pending.kind === "generate") {
          updateJob(pending.localJobId, {
            status: "done",
            cleaned: outputUrl,
            // The stored image is here; the stand-in has done its job.
            preview: null,
            conversationId,
            generationId,
          });
          // The result answers the opening turn in the thread, so the
          // conversation reads in order: the photo sent on the right, the
          // clean that came back on the left — the same shape a resumed
          // thread already has.
          appendMessage(pending.localJobId, {
            id: crypto.randomUUID(),
            role: "assistant",
            content: "Cleaned",
            image: outputUrl ?? undefined,
          });
        } else {
          updateJob(pending.localJobId, { cleaned: outputUrl, preview: null, generationId });
          appendMessage(pending.localJobId, {
            id: crypto.randomUUID(),
            role: "assistant",
            content: "Updated",
            image: outputUrl ?? undefined,
            note: intentLabel ?? undefined,
          });
          setRefining(false);
        }
      } else if (queueJob.status === "failed" || queueJob.status === "cancelled") {
        delete pendingJobs.current[queueJob.id];
        const message = failureMessage(queueJob, "The model returned no image");

        if (pending.kind === "generate") {
          updateJob(pending.localJobId, { status: "failed", error: message });
        } else {
          appendMessage(pending.localJobId, {
            id: crypto.randomUUID(),
            role: "assistant",
            content: message,
            retryInstruction: queueJob.request?.instruction || "",
          });
          setRefining(false);
        }
      }
    }
  }, [queueJobs]);

  if (!can(user, CLEANING_PERMISSION)) {
    return <ToolAccessNotice tool="Image Cleaning" />;
  }

  function updateJob(id: string, patch: Partial<Job>) {
    setJobs((current) => current.map((job) => (job.id === id ? { ...job, ...patch } : job)));
  }

  /**
   * Reads the dropped photos, then checks whether any of them has been
   * cleaned before — already in this batch, or by anyone in the organization
   * — and asks before adding those. Never blocks: a failed check just adds
   * them, and confirming adds them anyway. Whether to pay for it twice is the
   * person's call; the point is that they know.
   */
  async function handleAdd(files: File[]) {
    setError("");
    // A paste reaches here without the upload zone's own limit.
    if (maxImages !== undefined) {
      files = files.slice(0, Math.max(0, maxImages - items.length));
      if (files.length === 0) return;
    }
    let added: CleaningUpload[];
    try {
      added = await Promise.all(
        files.map(async (file) => {
          const dataUrl = await compressImage(file);
          /*
           * A pick from the library is the stored copy, not the file that was
           * first uploaded — so it carries the photo's own fingerprint (the
           * original file's, where there is one). Stored with this upload, that
           * keeps it the same photo to every later check and to the library;
           * a hash of the stored bytes would record it as a new one.
           */
          const origin = libraryOriginOf(file);
          const [sourceChecksum, checksum] = await Promise.all([
            origin ? origin.fingerprint : fingerprintFile(file),
            fingerprintDataUrl(dataUrl),
          ]);
          const upload: CleaningUpload = { id: crypto.randomUUID(), name: file.name, dataUrl, sourceChecksum, checksum, fromLibrary: Boolean(origin) };
          return { ...upload, designNo: designNoFromFileName(upload) };
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read those files");
      return;
    }

    // Already waiting in this batch — or picked twice in the same drop.
    const inBatch = new Map<string, string>();
    for (const item of items) {
      const key = item.sourceChecksum ?? item.checksum;
      if (key) inBatch.set(key, item.name);
    }
    const repeats: Record<string, string> = {};
    for (const item of added) {
      const key = item.sourceChecksum ?? item.checksum;
      if (!key) continue;
      if (inBatch.has(key)) repeats[item.id] = inBatch.get(key)!;
      else inBatch.set(key, item.name);
    }

    // Cleaned before, anywhere in the organization.
    let earlier: Record<string, CleaningDuplicate> = {};
    const checks = added.flatMap((item) =>
      item.sourceChecksum && item.checksum
        ? [{ id: item.id, sourceChecksum: item.sourceChecksum, checksum: item.checksum }]
        : []
    );
    if (checks.length) {
      try {
        const res = await checkCleaningDuplicates(checks);
        if (res.status === "success") earlier = res.matches ?? {};
      } catch {
        // No answer is no warning — the upload goes ahead as it always did.
      }
    }

    /*
     * A library pick has no real file name, but if it was cleaned before, that
     * thread may carry the design number it was saved under — reuse it. Only
     * threads this person may open come back with an id; a failed lookup just
     * leaves the photo without one.
     */
    await Promise.all(
      added.map(async (item) => {
        const conversationId = earlier[item.id]?.latest.conversationId;
        if (item.designNo || !conversationId) return;
        try {
          const thread = await fetchConversation(conversationId);
          if (thread.status === "success" && thread.designNo) item.designNo = thread.designNo;
        } catch {
          // Nothing to suggest — the field stays as it is.
        }
      })
    );

    // Fill the design number from the first photo that suggests one, ready to
    // edit — only while the field is empty or still holds an earlier
    // auto-fill, so nothing the person typed is overwritten. A repeat photo
    // fills it too, whether or not it is then added.
    const suggested = added.map((item) => item.designNo).find(Boolean);
    if (suggested) {
      setDesignNo((current) => {
        if (current.trim() && current !== autoDesignNo.current) return current;
        autoDesignNo.current = suggested;
        return suggested;
      });
    }

    const flagged = added
      .filter((item) => repeats[item.id] || earlier[item.id])
      .map((item) => ({ item, inBatch: repeats[item.id] ?? null, earlier: earlier[item.id] ?? null }));

    if (!flagged.length) {
      setItems((current) => [...current, ...added]);
      return;
    }
    setDuplicates({ added, flagged });
  }

  /** The person's answer to the "used before" dialog. */
  function resolveDuplicates(uploadAnyway: boolean) {
    if (!duplicates) return;
    const skipped = new Set(duplicates.flagged.map(({ item }) => item.id));
    const keep = uploadAnyway ? duplicates.added : duplicates.added.filter((item) => !skipped.has(item.id));
    setItems((current) => [...current, ...keep]);
    setDuplicates(null);
  }

  /**
   * Hands every photo to the queue and returns.
   *
   * Used to run them one at a time and wait: the request itself was the only
   * record that work was happening, so firing them together risked the
   * provider's rate limit and closing the tab lost everything. Now the worker
   * owns both concerns — it decides how many run at once (WORKER_CONCURRENCY)
   * and it keeps running whatever this page does next.
   */
  async function handleGenerate() {
    if (items.length === 0) return;

    setRunning(true);
    setError("");
    const custom = useCustomPrompt ? customPrompt.trim() : "";
    const notes = extraNotes.trim();
    const label = designNo.trim();

    const queued: Job[] = items.map((item) => ({
      id: item.id,
      name: item.name,
      original: item.dataUrl,
      cleaned: null,
      status: "queued",
      // Opens with what was sent, photo included, so the thread shows the
      // before as well as the after.
      history: [
        openingTurn(item.id, item.dataUrl, custom || (notes ? `Clean this image — ${notes}` : "Clean this image")),
      ],
    }));
    setJobs(queued);
    setSelectedId(queued[0]?.id ?? null);

    for (const item of items) {
      // An untouched auto-fill means "use the file names": each photo gets its
      // own. Anything typed labels the whole batch.
      const typed = label && label !== autoDesignNo.current ? label : "";
      const itemDesignNo = typed || item.designNo || label;
      try {
        const result = await cleanImage({
          image: item.dataUrl,
          model,
          ...(quality ? { quality } : {}),
          // So the queue rail can show this photo rather than a bare spinner.
          preview: await makeThumbnail(item.dataUrl),
          // Stored with the upload, so the next time this photo is dropped
          // here it is recognised — see handleAdd.
          sourceChecksum: item.sourceChecksum,
          // Either prompt mode — it labels the run, it isn't part of the prompt.
          // A typed number labels the whole batch; left empty, each photo is
          // labelled with its own file name, which is usually the design code.
          ...(itemDesignNo ? { designNo: itemDesignNo } : {}),
          ...(custom
            ? { customPrompt: custom }
            : { variant: promptVariant, removeMarkings, ...(notes ? { extraNotes: notes } : {}) }),
        });

        if (result.status === "queued" && result.job) {
          pendingJobs.current[result.job.id] = { kind: "generate", localJobId: item.id };
          // Into the shared queue immediately, so the nav indicator shows it
          // without waiting for the first socket update.
          track(result.job);
          updateJob(item.id, { status: "running" });
        } else if (creditGuard(result)) {
          /*
           * Out of credits, so every photo still to come would be refused for
           * the same reason. Stopping here keeps that from becoming a request
           * per photo and a dialog that reopens behind itself — and the ones
           * already queued keep running, since they were paid for.
           */
          const from = items.indexOf(item);
          for (const remaining of items.slice(from)) {
            updateJob(remaining.id, { status: "failed", error: "Not enough credits" });
          }
          break;
        } else {
          updateJob(item.id, { status: "failed", error: result.message || "Could not queue this photo" });
        }
      } catch {
        updateJob(item.id, { status: "failed", error: "Could not reach the server" });
      }
    }

    setRunning(false);
  }

  /**
   * Appends one message to a job's thread via a functional update — never
   * reads `jobs` from the surrounding closure, since that snapshot can be
   * stale by the time an `await`ed request resolves.
   */
  function appendMessage(jobId: string, msg: ChatMsg) {
    setJobs((current) =>
      current.map((row) => (row.id === jobId ? { ...row, history: [...row.history, msg] } : row))
    );
  }

  /**
   * Applies a follow-up instruction to the selected result. Takes the text
   * explicitly rather than always reading `chatInput` state, so a suggestion
   * chip can fire the same request without waiting on a state update to land.
   */
  async function handleRefine(text: string) {
    const job = jobs.find((row) => row.id === selectedId);
    const instruction = text.trim();
    if (!job?.cleaned || job.readOnly || !instruction) return;

    // A marked-up copy IS the image this turn edits — the marks are the
    // instruction — not an extra reference beside the clean one. Sending it as
    // a reference showed two near-identical pictures in the thread and told
    // the model to treat the marks as mere inspiration. Same as every other
    // tool's refine (see useGenerationWorkspace).
    const source = annotatedPhoto || job.cleaned;
    const refsThisTurn = referenceImages;
    appendMessage(job.id, {
      id: crypto.randomUUID(),
      role: "user",
      content: instruction,
      // The version this turn changes — or its marked-up copy — so each
      // request shows what it was about.
      image: source,
      refImages: refsThisTurn.length ? refsThisTurn : undefined,
    });
    setChatInput("");
    setReferenceImages([]);
    setAnnotatedPhoto(null);
    setSelectedView(null);
    setRefining(true);
    setError("");

    /** A failed turn, keeping what to put back in the composer on retry. */
    const fail = (content: string) => {
      appendMessage(job.id, {
        id: crypto.randomUUID(),
        role: "assistant",
        content,
        retryInstruction: instruction,
        retryRefImages: refsThisTurn,
      });
      setRefining(false);
    };

    try {
      // A completed job hands back a stored url, sent as a reference the
      // backend fetches itself rather than downloaded and re-uploaded here.
      // Not cached back onto the job: `stored:` isn't something the stage can show.
      const editable = await toEditableImage(source);

      const result = await refineImage({
        refineImage: editable,
        instruction,
        model,
        ...(quality ? { quality } : {}),
        referenceImages: refsThisTurn,
        annotated: Boolean(annotatedPhoto),
        conversationId: job.conversationId,
        parentGenerationId: job.generationId,
        // The image being refined, so the rail shows the piece rather than the
        // photo this thread originally started from.
        preview: await editPreview(editable),
      });

      if (result.status === "queued" && result.job) {
        pendingJobs.current[result.job.id] = { kind: "refine", localJobId: job.id };
        track(result.job);
        // `refining` stays true until the resolver effect sees this settle —
        // the thread keeps its skeleton bubble in the meantime.
      } else {
        fail(result.message || "Could not queue this change");
      }
    } catch {
      fail("Could not reach the server");
    }
  }

  function retry(msg: ChatMsg) {
    if (msg.retryInstruction === undefined) return;
    setChatInput(msg.retryInstruction);
    setReferenceImages(msg.retryRefImages ?? []);
  }

  function startOver() {
    setJobs([]);
    setItems([]);
    setSelectedId(null);
    setSelectedView(null);
    setChatInput("");
    // The next batch is most likely another design.
    setDesignNo("");
    autoDesignNo.current = null;
    attach.reset();
  }

  const selected = jobs.find((job) => job.id === selectedId) ?? null;
  const showResults = jobs.length > 0;
  const generatingSelected = selected?.status === "running" || selected?.status === "queued";
  /*
   * Picked back out of the library rather than uploaded. Usually from its
   * Image Cleaning folder, so "used before" is expected; the dialog then
   * speaks of adding the photo, since nothing is being uploaded.
   */
  const duplicatesPicked = Boolean(duplicates?.added.every((item) => item.fromLibrary));

  // Not part of the prompt — a label for History search, so it shows in both
  // prompt modes. Sits at the right end of the changes box's heading row.
  const designNoField = (
    <label className="flex flex-wrap items-center gap-2">
      <span className="text-[10px] font-medium uppercase tracking-widest text-faint">
        Design no. <span className="font-normal normal-case tracking-normal">(optional)</span>
      </span>
      <input
        type="text"
        value={designNo}
        onChange={(event) => setDesignNo(event.target.value)}
        maxLength={DESIGN_NO_MAX}
        disabled={running}
        placeholder="e.g. R-1203"
        className="w-48 rounded-lg border border-white/10 bg-surface-raised px-2.5 py-1.5 text-xs text-cream outline-none transition-colors placeholder:text-faint focus:border-gold/40 disabled:opacity-50"
      />
      {items.length > 1 && designNo.trim() && designNo !== autoDesignNo.current && (
        <span className="text-[11px] text-faint">Applies to all {items.length} photos</span>
      )}
    </label>
  );

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ToolHeader onReset={showResults ? startOver : undefined} />

      <ErrorBanner message={error} />

      {resuming ? (
        // A chat opened from History (or the queue) is on its way.
        <OpeningRun hint="Loading the photo and every change made to it" />
      ) : !showResults ? (
        <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
          <div className="mx-auto max-w-6xl space-y-6">
            <UploadZone
              items={items}
              onAdd={handleAdd}
              onRemove={(id) => {
                const left = items.filter((i) => i.id !== id);
                setItems(left);
                // An auto-filled name follows the photos: re-fill from what's
                // left, or clear it. A typed number is left alone.
                if (designNo === autoDesignNo.current) {
                  const next = left.map((i) => i.designNo).find(Boolean) ?? null;
                  autoDesignNo.current = next;
                  setDesignNo(next ?? "");
                }
              }}
              disabled={running}
              max={maxImages}
            />

            <section className="space-y-2">
              {/* The same description card the other tools use, model picker in
                  its footer. Default: optional extras added to the built-in
                  instructions. Write my own: the whole instruction. Its
                  heading row carries the two choices that shape it — which
                  instructions, right by the box they change — and the design
                  number at the far end. */}
              <PromptCard
                label={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {useCustomPrompt ? "Your prompt" : <span>Changes <span className="font-normal normal-case text-faint">(optional)</span></span>}
                    <span className="flex items-center gap-1.5 font-normal normal-case tracking-normal">
                      <PromptModeButton active={!useCustomPrompt} onClick={() => setUseCustomPrompt(false)} icon={Sparkles}>
                        Default
                      </PromptModeButton>
                      <PromptModeButton active={useCustomPrompt} onClick={() => setUseCustomPrompt(true)} icon={PenLine}>
                        Write my own
                      </PromptModeButton>
                    </span>
                  </span>
                }
                aside={designNoField}
                value={useCustomPrompt ? customPrompt : extraNotes}
                onChange={useCustomPrompt ? setCustomPrompt : setExtraNotes}
                rows={4}
                placeholder={
                  useCustomPrompt
                    ? "Write the full retouch prompt yourself — e.g. “pure white background, remove dust and scratches, keep the design exactly”…"
                    : "Small changes on top of the default — e.g. “soft shadow under the ring”, “make the diamonds brighter”, “rose gold metal”…"
                }
                onPasteImage={running ? undefined : (file) => handleAdd([file])}
                footerEnd={
                  <InlineModelSelect
                    models={modelOptions}
                    value={model}
                    onChange={(next) => {
                      setModel(next);
                      setPickedQuality(null);
                    }}
                    showQuality
                    quality={quality}
                    onQualityChange={setPickedQuality}
                    align="right"
                  />
                }
              />

              <p className="text-[11px] text-faint">
                {useCustomPrompt
                  ? "Your own prompt from scratch — the built-in retouch prompt is not used at all."
                  : "The built-in retouch prompt, plus any small changes you add above (optional)."}
              </p>

              {/* Part of the built-in prompt, so hidden for "Write my own",
                  where the person's own words decide. */}
              {!useCustomPrompt && (
                <label className="flex w-fit cursor-pointer items-center gap-2 text-[11px] text-muted transition-colors hover:text-cream">
                  <input
                    type="checkbox"
                    checked={removeMarkings}
                    onChange={(event) => setRemoveMarkings(event.target.checked)}
                    disabled={running}
                    className="h-3.5 w-3.5 cursor-pointer accent-gold"
                  />
                  Remove engravings, hallmarks &amp; brand stamps
                </label>
              )}
            </section>

            <button
              onClick={handleGenerate}
              disabled={running || items.length === 0 || (useCustomPrompt && !customPrompt.trim())}
              className="ml-auto flex items-center justify-center gap-2 rounded-lg border border-gold/30 bg-gold/15 px-4 py-2.5 text-xs font-semibold text-gold transition-colors hover:bg-gold/25 disabled:opacity-50"
            >
              {running ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
              {items.length > 1 ? `Clean ${items.length} photos` : "Clean photo"}
            </button>
          </div>
        </div>
      ) : (
        <StudioSplitLayout
          chatRail={
            <>
              {jobs.length > 1 && (
                <ul className="grid shrink-0 grid-cols-5 gap-1.5 border-b border-white/[0.06] p-3">
                  {jobs.map((job) => (
                    <li key={job.id}>
                      <button
                        onClick={() => {
                          setSelectedId(job.id);
                          setSelectedView(null);
                        }}
                        className={cn(
                          "relative block aspect-square w-full overflow-hidden rounded-lg border transition-colors",
                          job.id === selectedId ? "border-gold/50" : "border-white/10 hover:border-gold/25"
                        )}
                      >
                        {/* The stored thumbnail at 60px, not the cleaned original. */}
                        <ThumbImage
                          src={job.cleaned ?? job.preview ?? job.original}
                          alt={job.name}
                          sizes="60px"
                          className="object-cover"
                        />
                        {job.status !== "done" && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/50">
                            {job.status === "running" && <Loader2 size={12} className="animate-spin text-white" />}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <ChatMessages
                history={selected?.history ?? []}
                busy={refining || generatingSelected}
                busyImages={selected?.preview ? [selected.preview] : undefined}
                onSelectResult={setSelectedView}
                onRetry={selected?.readOnly ? undefined : retry}
                hints={
                  // Under the first clean, until the user sends a follow-up of their own.
                  !selected?.readOnly && selected?.cleaned && selected.history.filter((msg) => msg.role === "user").length <= 1
                    ? REFINE_SUGGESTIONS
                    : undefined
                }
                onHint={(hint) => handleRefine(hint)}
              />

              <div className="shrink-0 border-t border-white/[0.06] p-3">
                {selected?.readOnly ? (
                  <ReadOnlyChatNotice ownerName={selected.readOnly.ownerName} />
                ) : (
                <ChatInputBar
                  value={chatInput}
                  onChange={setChatInput}
                  onSend={() => handleRefine(chatInput)}
                  busy={refining || !selected?.cleaned}
                  attachments={attach.attachments}
                  onOpenAttachment={attach.setPreviewAttachment}
                  onRemoveAttachment={attach.removeAttachment}
                  onAttachFiles={attach.addReferenceImages}
                  onPasteImage={(file) => attach.addReferenceImages([file])}
                  modelOptions={modelOptionsForInput}
                  modelValue={model}
                  onModelChange={setModel}
                  placeholder={selected?.cleaned ? "Describe a change…" : "Waiting for the first result…"}
                />
                )}
              </div>
            </>
          }
          stage={
            <>
              <GenerationStage
                src={selectedView ?? selected?.cleaned ?? selected?.preview ?? null}
                // Only until the preview lands — after that the stage has the
                // result to show, dimmed behind nothing.
                busy={generatingSelected && !selected?.preview}
                busyLabel="Generating…"
                emptyLabel={selected?.error ?? "Nothing yet"}
                downloadName={selected ? `cleaned-${selected.name}` : undefined}
                // Hidden while the annotation toolbar occupies the same corner.
                onExpand={annotating ? undefined : setLightboxSrc}
                onAnnotate={
                  annotating || !selected?.cleaned || selected.readOnly
                    ? undefined
                    : (src) => setAnnotating({ src, target: "stage" })
                }
              />

              {annotating && annotating.target === "stage" && selected && (
                <AnnotationOverlay
                  src={annotating.src}
                  // The shared writer handles the stage target now, so this no
                  // longer needs its own copy of "put it in the photo slot".
                  onAttach={attach.saveAnnotation}
                  onClose={() => setAnnotating(null)}
                />
              )}
            </>
          }
        />
      )}

      <AnnotationLayer attachments={attach} lightboxSrc={lightboxSrc} onCloseLightbox={() => setLightboxSrc(null)} />

      <ConfirmDialog
        open={Boolean(duplicates)}
        title={
          duplicates && duplicates.flagged.length > 1
            ? `${duplicates.flagged.length} of these photos were used before`
            : "This photo was used before"
        }
        message={duplicates ? <DuplicateList flagged={duplicates.flagged} picked={duplicatesPicked} /> : null}
        confirmLabel={duplicatesPicked ? "Add anyway" : "Upload anyway"}
        cancelLabel={duplicates && duplicates.flagged.length > 1 ? "Skip these" : duplicatesPicked ? "Don't add" : "Don't upload"}
        destructive={false}
        onConfirm={() => resolveDuplicates(true)}
        onCancel={() => resolveDuplicates(false)}
      />
    </div>
  );
}

/**
 * What the "used before" dialog says about each photo: who cleaned it and
 * when, or that it is already in this batch — with a way to look at the
 * earlier result, which opens in a new tab so the upload in progress here
 * isn't lost.
 */
function DuplicateList({
  flagged,
  picked,
}: {
  flagged: { item: CleaningUpload; inBatch: string | null; earlier: CleaningDuplicate | null }[];
  /** Picked from the library, so "add" rather than "upload". */
  picked: boolean;
}) {
  return (
    <div className="space-y-3">
      <ul className="max-h-60 space-y-2 overflow-y-auto">
        {flagged.map(({ item, inBatch, earlier }) => {
          const href =
            earlier?.latest.conversationId && workspacePathFor("cleaning", earlier.latest.modelLabel)
              ? `${workspacePathFor("cleaning", earlier.latest.modelLabel)}?conversationId=${earlier.latest.conversationId}`
              : null;
          const others = earlier ? earlier.people.filter((person) => person !== earlier.latest.userName) : [];

          return (
            <li key={item.id} className="flex items-start gap-2.5">
              <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md border border-white/10 bg-surface-raised">
                <Image src={item.dataUrl} alt={item.name} fill sizes="40px" className="object-cover" />
              </span>
              <span className="min-w-0 space-y-0.5">
                <span className="block truncate text-[11px] font-medium text-cream">{item.name}</span>
                {earlier && (
                  <span className="block text-[11px] text-muted">
                    Cleaned by{" "}
                    <span className="font-medium text-cream">
                      {earlier.latest.isOwn ? "you" : earlier.latest.userName}
                    </span>{" "}
                    on {formatDay(earlier.latest.createdAt)}
                    {earlier.times > 1 && ` · ${earlier.times} times`}
                    {others.length > 0 && ` · also ${others.join(", ")}`}
                    {href && (
                      <>
                        {" · "}
                        <a href={href} target="_blank" rel="noreferrer" className="text-gold hover:underline">
                          View result
                        </a>
                      </>
                    )}
                  </span>
                )}
                {inBatch && (
                  <span className="block text-[11px] text-muted">
                    Already added in this batch{inBatch !== item.name ? ` as ${inBatch}` : ""}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] text-faint">
        Cleaning it again uses credits again. You can still {picked ? "add" : "upload"} it if you need to.
      </p>
    </div>
  );
}

/** "3 Oct" this year, "3 Oct 2025" otherwise. */
function formatDay(iso: string) {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

function PromptModeButton({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Sparkles;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors",
        active
          ? "border-gold/30 bg-gold/10 text-gold"
          : "border-white/[0.07] bg-white/[0.03] text-muted hover:border-white/[0.14] hover:text-cream"
      )}
    >
      <Icon size={11} />
      {children}
    </button>
  );
}
