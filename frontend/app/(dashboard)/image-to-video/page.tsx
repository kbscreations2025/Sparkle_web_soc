"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ErrorBanner, OpeningRun, RunButton } from "@/components/studio/ToolChrome";
import { ReadOnlyChatNotice } from "@/components/studio/ReadOnlyChatNotice";
import { VideoPlayer } from "@/components/studio/VideoPlayer";
import Image from "next/image";
import { Download, Film, Lightbulb, Loader2, Maximize2, Plus, X } from "lucide-react";
import { JobProgressBar } from "@/components/studio/JobProgressBar";
import { Lightbox } from "@/components/studio/Lightbox";
import { AspectChips } from "@/components/studio/AspectChips";
import { OptionChips } from "@/components/studio/OptionChips";
import { PromptCard } from "@/components/studio/PromptCard";
import { InlineDropdown } from "@/components/studio/InlineDropdown";
import { LibraryPicker } from "@/components/studio/LibraryPicker";
import { uploadFrame } from "@/components/studio/UploadPrompt";
import { ToolHeader } from "@/components/studio/ToolHeader";
import {
  fetchConversationForTool,
  imageToVideo,
  type ConversationThread,
  VIDEO_REFERENCE_VIEWS,
  VIDEO_REFERENCE_MODE,
  DEFAULT_VIDEO_DURATION,
  DEFAULT_VIDEO_MODEL,
  VIDEO_ASPECTS,
  VIDEO_CAMERA_STYLES,
  VIDEO_MODELS,
  VIDEO_MOOD_STYLES,
  VIDEO_RESOLUTIONS,
  VIDEO_SCRIPT_MAX,
  VIDEO_TURNTABLE,
  type VideoModelId,
  type VideoSpin,
} from "@/lib/api";
import { compressImage, downloadImage, downloadName, makeThumbnail } from "@/lib/image";
import { useCreditGuard } from "@/lib/credit-guard";
import { useJobs } from "@/lib/jobs-context";
import { failureMessage, useSettledJob } from "@/lib/useSettledJob";
import { useAuth } from "@/lib/auth-context";
import { LIBRARY_PERMISSION } from "@/lib/library";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { PasteImages } from "@/components/studio/PasteImages";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/utils";

const PERMISSION = "tool.image_to_video.run";

/**
 * The angles that describe a ring, as named slots rather than a pile of
 * files.
 *
 * Two reasons, and the second is the real one. A labelled slot tells the user
 * which angles are worth photographing — "add another view" does not, and the
 * views people actually supplied were front-heavy. And because each slot is
 * named, the analysis pass can be *told* which photograph is the back rather
 * than inferring it, which is what makes the symmetry judgement it now makes
 * coherent: mirroring is meaningless if you don't know which side you're
 * looking at.
 *
 * Only the four angles a 360° turns through (VIDEO_TURNTABLE) — Top and
 * loose extra views are gone, as they never reached the clip itself. Their
 * labels must stay as the backend reads them, though for a studio 360° they
 * are hints: the backend reads what each photo really shows, so a top view
 * left in the Back slot is used as a reference, not as the back. Other side
 * is its own photo rather than a mirrored Side: a bypass shank or a one-sided
 * pavé is not the same from both sides.
 *
 * Each empty slot shows a faded example of its angle, so it is clear which
 * photo goes where. Back and Other side are the Front and Side examples
 * mirrored — how a typical ring looks from behind and from its other side.
 */
const NAMED_VIEWS = [
  { id: "front", label: "Front", hint: "Standing, facing you", example: "/product-views/upright.jpg", mirror: false },
  { id: "side", label: "Side", hint: "Profile", example: "/product-views/side.jpg", mirror: false },
  { id: "back", label: "Back", hint: "From behind", example: "/product-views/upright.jpg", mirror: true },
  { id: "other-side", label: "Other side", hint: "Opposite profile", example: "/product-views/side.jpg", mirror: true },
] as const;

type NamedViewId = (typeof NAMED_VIEWS)[number]["id"];
const VIEW_OPTIONS = NAMED_VIEWS.map(({ id, label }) => ({ value: id, label }));

const EMPTY_SLOTS: Record<NamedViewId, string | null> = { front: null, side: null, back: null, "other-side": null };

/** The size of the smaller copy kept beside a clip, by the clip's own — one step down (backend video/lite.js). */
const LITE_STEP: Record<string, string> = { "1080p": "720p", "720p": "480p" };

/** The allowed length nearest to what was picked — of a loop, or of a model's clips. */
function nearestLength(lengths: readonly number[], seconds: number) {
  return lengths.reduce((best, option) => (Math.abs(option - seconds) < Math.abs(best - seconds) ? option : best));
}

/**
 * Image to Video: a piece, animated — from one view of it or up to four.
 *
 * The extra views are not extra clips. They are the same object photographed
 * from different angles, handed to Veo as references so that when the camera
 * swings behind the piece it films the real back rather than an invented one.
 * The cost is stated on the page, because it is not obvious: with more than
 * one view there is no pinned opening frame.
 *
 * No refine loop — a clip can't be edited by asking, only regenerated — so
 * this doesn't use the shared generate-then-refine workspace. What matters
 * most here is that the wait is minutes rather than seconds, which is
 * exactly why the run is followed through the queue: this page can be
 * closed and the clip will still be waiting.
 */
export default function ImageToVideoPage() {
  const { user } = useAuth();
  const { jobs, track } = useJobs();
  const creditGuard = useCreditGuard();

  /** One photo per named angle — replacing a slot's photo is how a bad one is corrected. */
  const [slots, setSlots] = useState<Record<NamedViewId, string | null>>(EMPTY_SLOTS);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [camera, setCamera] = useState<string>(VIDEO_CAMERA_STYLES[0].id);
  const [spin, setSpin] = useState<VideoSpin>(VIDEO_TURNTABLE.spins[0].id);
  const [mood, setMood] = useState<string>(VIDEO_MOOD_STYLES[0].id);
  const [model, setModel] = useState<VideoModelId>(DEFAULT_VIDEO_MODEL);
  const [aspectRatio, setAspectRatio] = useState<string>(VIDEO_ASPECTS[0].id);
  const [resolution, setResolution] = useState<string>(VIDEO_RESOLUTIONS[0].id);
  const [durationSeconds, setDurationSeconds] = useState<number>(DEFAULT_VIDEO_DURATION);
  const [status, setStatus] = useState<"idle" | "rendering" | "done" | "failed">("idle");
  const [error, setError] = useState("");
  /** Whether the clip being shown is a pinned 360° — it is made to loop, so it plays as one. */
  const [loopResult, setLoopResult] = useState(false);

  /** Each named slot owns its own picker, so one file lands in one slot. */
  const slotInputs = useRef<Partial<Record<NamedViewId, HTMLInputElement | null>>>({});
  /**
   * The angle the library is filling while it is open — one dialog for the
   * page, aimed at whichever slot was clicked. Without the grant a slot opens
   * its own file dialog, as before.
   */
  const [librarySlot, setLibrarySlot] = useState<NamedViewId | null>(null);
  const canBrowseLibrary = can(user, LIBRARY_PERMISSION);
  /** The angle whose photo is open full size — a tile is too small to judge a photo by. */
  const [previewSlot, setPreviewSlot] = useState<NamedViewId | null>(null);
  /** The empty slot a file is being dragged over, lit like every other upload. */
  const [dropSlot, setDropSlot] = useState<NamedViewId | null>(null);
  /**
   * The run this page is following. State rather than a ref because the
   * progress bar renders from it — a ref write would not re-render, so the
   * bar would lag a tick behind the job it is measuring.
   */
  const [jobId, setJobId] = useState<string | null>(null);

  const job = jobId ? (jobs.find((entry) => entry.id === jobId) ?? null) : null;

  useSettledJob(job, (settled) => {
    setJobId(null);

    const url = settled.status === "completed" ? (settled.result?.outputUrl ?? null) : null;
    if (url) {
      setVideoUrl(url);
      setStatus("done");
      return;
    }

    setStatus("failed");
    setError(
      settled.status === "completed"
        ? "The model returned no video"
        : failureMessage(settled, "Could not render that clip")
    );
  });

  /*
   * Arriving from History (or the queue) with ?conversationId=… shows that clip beside the photos it was
   * made from. `thread` is null when it could not be loaded, or once "New clip" has put it away.
   */
  const resumeId = useSearchParams().get("conversationId");
  const [reopened, setReopened] = useState<{ id: string; thread: ConversationThread | null } | null>(null);
  const resuming = Boolean(resumeId) && reopened?.id !== resumeId;

  useEffect(() => {
    if (!resumeId) return;
    let cancelled = false;
    void fetchConversationForTool(resumeId, "image_to_video").then((thread) => {
      if (!cancelled) setReopened({ id: resumeId, thread });
    });
    return () => {
      cancelled = true;
    };
  }, [resumeId]);

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Image to Video" />;
  }

  /*
   * What the run sends: the named angles that were filled, in the order they
   * are listed.
   *
   * The order is not cosmetic. The first entry is the primary view — the
   * opening frame on a single-view run — and the first three are what Veo
   * takes as references, so Front/Side/Back reach the model first.
   */
  const filledNamed = NAMED_VIEWS.filter((view) => slots[view.id]);
  const photos = filledNamed.map((view) => slots[view.id] as string);
  /** Parallel to `photos` — tells the analysis which angle each photo is. */
  const viewLabels = filledNamed.map((view) => view.label);

  /*
   * The studio 360°: the orbit camera with any photo of the piece. The backend
   * studies the photos together, works out every angle the turn needs, draws
   * one matching set of studio frames — one camera height, one distance, one
   * light, pure white — checks each against the photos, and films the turn
   * between them (backend video/keyframes.js). Any one or two angles are
   * enough; with no Front photo the front is drawn too.
   */
  const turntable = camera === "orbit" && photos.length > 0;
  const loopSeconds = nearestLength(VIDEO_TURNTABLE.lengths, durationSeconds);
  const multiView = photos.length > 1;
  /** A 360° starts from any photo; every other camera opens on the Front photo itself. */
  const hasPhotos = camera === "orbit" ? photos.length > 0 : Boolean(slots.front);
  /** The user's own script stands in for the camera and the mood, so it can't be left empty. */
  const scripted = camera === "script";
  const scriptLength = description.trim().length;
  const canRun = hasPhotos && (!scripted || (scriptLength > 0 && scriptLength <= VIDEO_SCRIPT_MAX));

  /*
   * With more than one view the settings are not all the user's to choose.
   * Reference mode accepts exactly one combination, shown as the locked
   * values rather than left displaying picks the run would ignore. A pinned
   * 360° fixes only the model; its length is the finished loop's.
   */
  const referenceMode = multiView && !turntable;
  const effective = turntable
    ? { model: VIDEO_TURNTABLE.model, aspectRatio, resolution, durationSeconds: loopSeconds }
    : referenceMode
      ? VIDEO_REFERENCE_MODE
      : { model, aspectRatio, resolution, durationSeconds };

  /**
   * What each angle is for, tagged on its empty slot so the best inputs are
   * plain. A 360° takes any photos, and Front + Side carry the most design;
   * the Back matters only when it differs from the front, the Other side only
   * on a one-sided piece. Every other camera opens on the Front photo itself.
   */
  function needOf(id: NamedViewId): { label: string; tone: "required" | "recommended" | "optional" } {
    if (camera === "orbit") {
      if (id === "front" || id === "side") return { label: "Recommended", tone: "recommended" };
      if (id === "back") return { label: "If it differs", tone: "optional" };
      return { label: "If one-sided", tone: "optional" };
    }
    if (id === "front") return { label: "Required", tone: "required" };
    return { label: "Optional", tone: "optional" };
  }

  /**
   * One named angle. Replaces whatever that slot held — picking a new Back is
   * how you correct a bad Back, not how you add a fifth view.
   */
  async function acceptSlot(id: NamedViewId, files: FileList | File[] | null | undefined) {
    const file = Array.from(files ?? [])[0];
    if (!file) return;

    try {
      const compressed = await compressImage(file);
      setSlots((current) => ({ ...current, [id]: compressed }));
      setVideoUrl(null);
      setStatus("idle");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that file");
    }
  }

  /** A photo pasted into the box goes to the first angle still empty, in the order listed. */
  function acceptPasted(file: File) {
    const empty = NAMED_VIEWS.find((view) => !slots[view.id]);
    if (!empty) {
      setError("Every angle already has a photo — replace one by clicking it.");
      return;
    }
    void acceptSlot(empty.id, [file]);
  }

  async function handleRender() {
    // A 360° starts from any photo; every other clip from the Front photo.
    if (!canRun) return;
    setError("");
    setVideoUrl(null);
    setStatus("rendering");

    const preview = await makeThumbnail(photos[0]);
    setLoopResult(turntable);
    const res = await imageToVideo({
      images: photos,
      // Which angle each photo is, so the analysis can say "the back shows…"
      // rather than working it out — and so its symmetry judgement has sides
      // to reason about. A pinned 360° also reads them to know which photo
      // each segment of the turn starts and ends on.
      viewLabels,
      description,
      camera,
      mood,
      preview,
      // Multi-view runs send the locked combination, matching what the
      // settings card is showing and what the backend will enforce anyway.
      ...(turntable ? { turntable: true, spin, ...effective } : effective),
    });

    if (res.status === "queued" && res.job) {
      setJobId(res.job.id);
      track(res.job);
    } else if (creditGuard(res)) {
      setStatus("idle");
    } else {
      setStatus("failed");
      setError(res.message || "Could not queue this clip");
    }
  }

  function reset() {
    setSlots(EMPTY_SLOTS);
    setVideoUrl(null);
    setStatus("idle");
    setError("");
    setJobId(null);
  }

  const rendering = status === "rendering";

  /** Each model has its own lengths and sizes — the pickers offer only those. */
  const modelSpec = VIDEO_MODELS.find((entry) => entry.id === effective.model) ?? VIDEO_MODELS[0];
  const lengths: readonly number[] = turntable ? VIDEO_TURNTABLE.lengths : modelSpec.durations;

  /** Switching model snaps length and resolution onto what the new one accepts. */
  function chooseModel(next: VideoModelId) {
    const spec = VIDEO_MODELS.find((entry) => entry.id === next) ?? VIDEO_MODELS[0];
    setModel(next);
    const lengths: readonly number[] = spec.durations;
    if (!lengths.includes(durationSeconds)) setDurationSeconds(nearestLength(lengths, durationSeconds));
    const sizes: readonly string[] = spec.resolutions;
    if (!sizes.includes(resolution)) setResolution(sizes[0]);
  }

  if (resuming) return <OpeningRun label="Opening the clip…" hint="Loading the photos and the video made from them" />;
  if (reopened?.thread) {
    return (
      <ReopenedClip
        thread={reopened.thread}
        onReset={() => {
          reset();
          setReopened({ id: reopened.id, thread: null });
        }}
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      {status !== "idle" && <ToolHeader onReset={reset} resetLabel="New clip" />}
      <ErrorBanner message={error} />

      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            {/*
              Four named angles, each showing an example of itself.

              A single dropzone asked for "views" and got four photographs of
              the front. Naming the slots is the instruction: it says which
              angles are worth taking, shows at a glance which one is still
              missing, and lets a bad Back be replaced rather than removed and
              re-added at the end of a list.
            */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-cream">Views</p>
                <span className="text-[10px] text-faint">
                  {photos.length}/{NAMED_VIEWS.length}
                </span>
              </div>

              {/* Same note style as Views Generator's. Shown before a camera is picked: the photos usually go in first. */}
              <p className="flex items-start gap-2 rounded-lg border border-gold/30 bg-gold/[0.08] px-3 py-2 text-[12px] leading-snug text-cream">
                <Lightbulb size={14} aria-hidden className="mt-px shrink-0 text-gold" />
                <span>
                  <strong className="font-semibold">Keep the piece the same size and in the same place in every photo.</strong> If one is bigger, smaller or off-centre, the video can jump or change shape.
                </span>
              </p>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {NAMED_VIEWS.map((view) => {
                  const src = slots[view.id];
                  const need = needOf(view.id);
                  return (
                    <div
                      key={view.id}
                      data-paste-box={view.id}
                      className={cn("relative overflow-hidden rounded-lg", src ? "border border-white/10 bg-white/[0.03]" : uploadFrame({ dragging: dropSlot === view.id }))}
                    >
                      <button
                        type="button"
                        onClick={() => (canBrowseLibrary ? setLibrarySlot(view.id) : slotInputs.current[view.id]?.click())}
                        onDragOver={(event) => {
                          event.preventDefault();
                          setDropSlot(view.id);
                        }}
                        onDragLeave={() => setDropSlot(null)}
                        onDrop={(event) => {
                          event.preventDefault();
                          setDropSlot(null);
                          acceptSlot(view.id, event.dataTransfer.files);
                        }}
                        className="block aspect-square w-full"
                        aria-label={src ? `Replace the ${view.label} view` : `Add the ${view.label} view`}
                      >
                        {src ? (
                          <span className="relative block h-full w-full">
                            <Image
                              src={src}
                              alt={`${view.label} view of the piece`}
                              fill
                              sizes="160px"
                              className="object-contain"
                            />
                          </span>
                        ) : (
                          // A faded example of this angle behind the label —
                          // which photo goes here, shown rather than described.
                          <span className="relative flex h-full w-full flex-col items-center justify-end gap-0.5 px-1 pb-2 text-center">
                            <Image
                              src={view.example}
                              alt=""
                              fill
                              sizes="160px"
                              // Multiply drops the example's white backdrop into the tile, leaving only the ring.
                              className={cn("object-contain p-3 pb-8 opacity-[0.45] mix-blend-multiply", view.mirror && "-scale-x-100")}
                            />
                            <span
                              className={cn(
                                "absolute left-1.5 top-1.5 rounded-full px-1.5 py-px text-[8px] font-semibold uppercase leading-[14px] tracking-wide",
                                need.tone === "required"
                                  ? "border border-gold/30 bg-gold/15 text-gold"
                                  : need.tone === "recommended"
                                    ? "border border-gold/25 text-gold/80"
                                    : "bg-black/[0.04] text-faint"
                              )}
                            >
                              {need.label}
                            </span>
                            <span className="relative flex items-center gap-1 text-[11px] font-semibold leading-tight text-cream">
                              <span aria-hidden className="flex h-4 w-4 items-center justify-center rounded-full bg-gold/15 text-gold">
                                <Plus size={10} />
                              </span>
                              {view.label}
                            </span>
                            <span className="relative text-[9px] leading-tight text-faint">{view.hint}</span>
                          </span>
                        )}
                      </button>

                      {src && (
                        <>
                          {/* Top-left, opposite the remove button: the tile itself
                              still replaces the photo, as before. */}
                          <button
                            type="button"
                            onClick={() => setPreviewSlot(view.id)}
                            aria-label={`Preview the ${view.label} view`}
                            title="Preview"
                            className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/85 backdrop-blur-sm transition-colors hover:bg-black/75"
                          >
                            <Maximize2 size={11} />
                          </button>
                          {/* Bottom-left, so a long name like "Other side" never runs under the remove button. */}
                          <Select
                            value={view.id}
                            // Trades places with whatever is there, so putting a photo right never loses one.
                            onChange={(to) => setSlots((current) => ({ ...current, [view.id]: current[to as NamedViewId], [to]: src }))}
                            options={VIEW_OPTIONS}
                            ariaLabel={`${view.label} view. Move this photo to another view`}
                            title="Wrong view? Move this photo"
                            className="absolute bottom-1.5 left-1.5 min-h-6 max-w-[calc(100%-0.75rem)] gap-1 rounded-full bg-black/55 px-2 text-[10px] font-medium text-white/85 backdrop-blur-sm transition-colors hover:bg-black/75"
                          />
                          <button
                            type="button"
                            onClick={() => setSlots((current) => ({ ...current, [view.id]: null }))}
                            aria-label={`Remove the ${view.label} view`}
                            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/85 backdrop-blur-sm transition-colors hover:bg-black/75"
                          >
                            <X size={12} />
                          </button>
                        </>
                      )}

                      <input
                        ref={(node) => {
                          slotInputs.current[view.id] = node;
                        }}
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(event) => {
                          acceptSlot(view.id, event.target.files);
                          event.target.value = "";
                        }}
                      />
                    </div>
                  );
                })}
              </div>
              <PasteImages onFiles={(images, box) => (box ? void acceptSlot(box as NamedViewId, images) : acceptPasted(images[0]))} />
              <LibraryPicker
                open={librarySlot !== null}
                onClose={() => setLibrarySlot(null)}
                onFiles={(files) => librarySlot && acceptSlot(librarySlot, files)}
                room={1}
              />
              <Lightbox src={previewSlot ? slots[previewSlot] : null} onClose={() => setPreviewSlot(null)} />

              <p className="text-[11px] leading-relaxed text-faint">
                {!hasPhotos
                  ? camera === "orbit"
                    ? "Any one or two angles work — two give a near-exact 360°. Front and Side carry the most design; add the Back if it differs from the front. Any background works."
                    : "Minimum: one Front photo — the clip starts from it. The other angles are optional and help the piece stay true as it moves."
                  : turntable
                    ? photos.length === 1
                      ? "One photo — every other angle is worked out from it and drawn before filming. A second angle makes the turn near-exact."
                      : `${photos.length} photos — every angle of the turn is worked out from them and checked against them, so the turn keeps the real design.`
                    : !multiView
                    ? "One view — the clip opens on this exact photo. Add a side or back so a turn shows the real thing rather than an invented one."
                    : photos.length <= VIDEO_REFERENCE_VIEWS
                      ? `${photos.length} views of one piece — the camera will film the real back and sides rather than inventing them. The clip won't open on any one of these photos.`
                      : `${photos.length} views of one piece. All ${photos.length} are analysed in detail to pin down the design — including whether it is symmetrical — and the first ${VIDEO_REFERENCE_VIEWS} also go to the model as visual references, which is its own limit. The clip won't open on any one of these photos.`}
              </p>
            </div>

            <OptionChips label="Camera" options={VIDEO_CAMERA_STYLES} value={camera} onChange={setCamera} />
            <p className="-mt-1 text-[11px] text-faint">
              {VIDEO_CAMERA_STYLES.find((entry) => entry.id === camera)?.description}
            </p>

            {camera === "orbit" && (
              <OptionChips
                label="Turns"
                options={VIDEO_TURNTABLE.spins.map((entry) => ({ ...entry, icon: <TurnIcon mirror={entry.id === "right-to-left"} /> }))}
                value={spin}
                onChange={setSpin}
              />
            )}

            {/* What a studio 360° does with the photos — said here because it
                is the camera choice that turns it on. */}
            {turntable && (
              <p className="-mt-1 rounded-lg border border-gold/20 bg-gold/[0.06] px-2.5 py-2 text-[11px] leading-relaxed text-gold/90">
                Studio 360°: your photos are studied together and every angle the turn needs is worked out from
                them, then drawn as matching studio frames — one camera height, one size, one light, pure white — and
                checked against your photos, so nothing jumps and the design holds. It doesn&apos;t matter which box a
                photo is in. The turn is filmed in parts on Wan 3.0, each part is checked for turning the right way,
                and they are joined at one steady speed into a seamless loop. A piece that is the same on both sides
                needs only half the filming, and is charged for half.
              </p>
            )}

          </div>

          <div className="space-y-4">
            {/* A studio 360° is filmed between frames drawn on pure white —
                one backdrop for every angle is what keeps the joins clean —
                so a mood can't apply, and is shown greyed rather than
                silently ignored. A script sets its own. */}
            <div inert={turntable || scripted} className={cn((turntable || scripted) && "opacity-45")}>
              <OptionChips label="Mood" options={VIDEO_MOOD_STYLES} value={mood} onChange={setMood} />
            </div>
            <p className="-mt-1 text-[11px] text-faint">
              {turntable
                ? "A 360° is filmed on seamless studio white, so every angle matches."
                : scripted
                ? "Your script sets the background and light."
                : VIDEO_MOOD_STYLES.find((entry) => entry.id === mood)?.description}
            </p>

            {/* Locked rather than hidden with more than one view: the
                values still matter to the user, they just aren't a choice
                in reference mode. */}
            {referenceMode && (
              <p className="rounded-lg border border-gold/20 bg-gold/[0.06] px-2.5 py-2 text-[11px] leading-relaxed text-gold/90">
                Multiple views need Veo&apos;s reference mode, which only runs on Veo 3.1 Standard at 8s, 720p and
                16:9. Drop back to one view for the other models, lengths and shapes.
              </p>
            )}

            {/* The same shape picker the image tools use, out of the
                settings card and on its own: a ratio is chosen by its
                outline, which a pair of text chips in a row cannot show. */}
            <AspectChips
              options={VIDEO_ASPECTS}
              value={effective.aspectRatio}
              onChange={setAspectRatio}
              disabled={referenceMode}
            />

            {/* Model and length sit on the box, like the image tools. */}
            <PromptCard
              label={scripted ? "Your script" : "Anything else"}
              value={description}
              onChange={setDescription}
              rows={scripted ? 7 : undefined}
              placeholder={
                scripted
                  ? "Write what happens, step by step. For example: Start close on the centre stone. Slowly pull back to show the whole ring on white marble. Morning light moves across it. Hold still at the end."
                  : "Optional — extra direction for the motion"
              }
              aside={
                scripted && (
                  <span className={cn("text-[10px]", scriptLength > VIDEO_SCRIPT_MAX ? "font-semibold text-error" : "text-faint")}>
                    {scriptLength}/{VIDEO_SCRIPT_MAX}
                  </span>
                )
              }
              footerStart={
                <InlineDropdown
                  label="Length"
                  value={String(effective.durationSeconds)}
                  disabled={referenceMode}
                  onChange={(next) => setDurationSeconds(Number(next))}
                  options={lengths.map((seconds) => ({ value: String(seconds), label: `${seconds}s` }))}
                  panelClassName="w-[92px]"
                />
              }
              footerEnd={
                <div className="flex min-w-0 items-center gap-2">
                  <InlineDropdown
                    label="Model"
                    value={effective.model}
                    disabled={multiView}
                    onChange={(next) => chooseModel(next as VideoModelId)}
                    options={VIDEO_MODELS.map((entry) => ({
                      value: entry.id,
                      label: entry.label,
                      hint: entry.description,
                      group: entry.provider,
                      badge: "badge" in entry ? entry.badge : undefined,
                    }))}
                    triggerClassName="max-w-[150px] sm:max-w-[170px]"
                    panelClassName="w-[210px] max-h-[300px] !overflow-y-auto"
                  />
                  <InlineDropdown
                    label="Resolution"
                    value={effective.resolution}
                    disabled={referenceMode}
                    onChange={setResolution}
                    options={modelSpec.resolutions.map((id) => ({ value: id, label: id }))}
                    align="right"
                    panelClassName="w-[92px]"
                  />
                </div>
              }
              // A pasted photo is another view of the piece, not text — same
              // as dropping it on the uploader, just without leaving the
              // keyboard. Diverted before it can land in the prompt as an
              // unrenderable image.
              onPasteImage={acceptPasted}
            />

            <RunButton
              onClick={handleRender}
              disabled={!canRun || rendering}
              icon={rendering ? <Loader2 size={14} className="animate-spin" /> : <Film size={14} />}
            >
              {rendering
                ? "Rendering…"
                : !hasPhotos
                  ? camera === "orbit"
                    ? "Add a photo to start"
                    : "Add the Front photo to start"
                  : !canRun
                  ? scriptLength
                    ? "Shorten your script to start"
                    : "Write your script to start"
                  : scripted
                  ? `Film your script · ${effective.durationSeconds}s`
                  : turntable
                  ? `Film a studio 360° · ${effective.durationSeconds}s`
                  : `Animate ${multiView ? `these ${photos.length} views` : "this photo"} · ${effective.durationSeconds}s`}
            </RunButton>

            {rendering && job && (
              <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-surface-raised p-3">
                <JobProgressBar percent={job.progress} />
                <p className="text-[11px] text-faint">
                  {job.phase === "analysing"
                    ? "Reading the piece — stones, setting, band — so the clip can't drift from it…"
                    : job.phase === "framing"
                      ? "Drawing matching studio frames of every angle, so nothing jumps as it turns…"
                      : job.phase === "joining"
                      ? "Evening out the speed and joining the turns into one loop…"
                      : job.phase === "saving"
                        ? "Saving the clip…"
                        : loopResult
                          ? "Filming each quarter-turn between the studio frames — this takes a few minutes."
                          : "Rendering — this takes a few minutes."}{" "}
                  You can leave
                  this page; it will be in your queue and your history when it&apos;s done.
                </p>
              </div>
            )}

            {videoUrl && (
              <div className="space-y-2">
                <VideoPlayer src={videoUrl} loop={loopResult} className="aspect-video w-full" />
                <div className="flex justify-end">
                  <DownloadClip src={videoUrl} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A turntable seen from just above, its arrow on the side nearest the viewer: left to right, or mirrored. */
function TurnIcon({ mirror }: { mirror: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("shrink-0", mirror && "-scale-x-100")}
    >
      <path d="M17.5 14.6A10 5 0 1 0 13 16" />
      <path d="m10 12.8 3.2 3.2-3.2 3.2" />
    </svg>
  );
}

/**
 * A button, not `<a download>`. The download attribute is ignored on a cross-origin url, and the clip is
 * served from R2 — so the link opened the video in the tab instead of saving it. downloadImage pulls it
 * through our own backend, which marks it as an attachment.
 */
function DownloadClip({ src }: { src: string }) {
  return (
    <button
      type="button"
      onClick={() => downloadImage(src, downloadName(src, "jewellery", "video"))}
      className="flex shrink-0 items-center gap-1.5 rounded-full bg-cream px-4 py-2 text-[12px] font-semibold text-surface-raised shadow-sm transition-opacity hover:opacity-90"
    >
      <Download size={13} /> Download
    </button>
  );
}

/**
 * A finished clip opened again from History or the queue: the photos it was made from down the left, each
 * named by its angle, and the clip in a player filling the rest. Nothing to continue — a clip is filmed
 * again, not edited by asking — so "New clip" starts afresh. On a phone the clip comes first, photos below.
 */
function ReopenedClip({ thread, onReset }: { thread: ConversationThread; onReset: () => void }) {
  const [preview, setPreview] = useState<{ src: string; label: string } | null>(null);
  const turn = thread.generations[thread.generations.length - 1];
  const clip = turn.outputAssets[0];
  const labelOf = (index: number) => turn.video?.viewLabels?.[index] ?? `Photo ${index + 1}`;

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ToolHeader onReset={onReset} resetLabel="New clip" />
      {thread.readOnly && <ReadOnlyChatNotice ownerName={thread.ownerName} strip />}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-5 md:px-8 md:py-6">
        {/* On a wide screen the player takes the height that is left, so the whole clip fits without scrolling. */}
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 lg:min-h-0">

          <div className="flex flex-col gap-5 lg:min-h-[420px] lg:flex-1 lg:flex-row lg:gap-6">
            <section className="flex min-w-0 flex-col gap-3 lg:order-2 lg:flex-1">
              {clip ? (
                <VideoPlayer
                  src={clip.url}
                  liteSrc={clip.liteUrl}
                  qualities={turn.quality && LITE_STEP[turn.quality] ? { high: turn.quality, low: LITE_STEP[turn.quality] } : undefined}
                  poster={clip.thumbnailUrl || undefined}
                  loop={turn.video?.turntable}
                  title={turn.video?.turntable ? "Studio 360°" : "Clip"}
                  subtitle={[turn.model, turn.quality].filter(Boolean).join(" · ")}
                  onDownload={(copy) => {
                    const url = copy === "low" && clip.liteUrl ? clip.liteUrl : clip.url;
                    void downloadImage(url, downloadName(url, "jewellery", "video"));
                  }}
                  className="aspect-video w-full shadow-[0_18px_40px_-24px_rgba(0,0,0,0.6)] lg:aspect-auto lg:min-h-0 lg:flex-1"
                />
              ) : (
                <p className="text-[11px] text-faint">This run has no clip to show.</p>
              )}
              {turn.userPrompt && (
                <p className="text-[11px] leading-relaxed text-faint">
                  <span className="font-semibold text-muted">Direction: </span>
                  {turn.userPrompt}
                </p>
              )}
            </section>

            <aside className="thin-scrollbar shrink-0 lg:order-1 lg:w-32 lg:overflow-y-auto lg:pr-1">
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Photos used</h2>
                <span className="text-[10px] text-faint">{turn.inputAssets.length}</span>
              </div>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-1 lg:gap-2.5">
                {turn.inputAssets.map((photo, index) => (
                  <li key={photo.url}>
                    <button
                      type="button"
                      onClick={() => setPreview({ src: photo.url, label: labelOf(index) })}
                      aria-label={`${labelOf(index)} photo — open full size`}
                      className="block w-full overflow-hidden rounded-lg border border-white/10 bg-surface-raised transition-colors hover:border-gold/60"
                    >
                      <span className="relative block aspect-square w-full">
                        <Image src={photo.thumbnailUrl || photo.url} alt="" fill sizes="(min-width: 1024px) 128px, 25vw" className="object-contain p-1" />
                      </span>
                      <span className="block truncate border-t border-white/10 px-2 py-1.5 text-center text-[11px] font-semibold text-cream">
                        {labelOf(index)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
          </div>
        </div>
      </div>

      <Lightbox
        src={preview?.src ?? null}
        onClose={() => setPreview(null)}
        info={preview && <span className="text-sm font-semibold text-white">{preview.label}</span>}
      />
    </div>
  );
}
