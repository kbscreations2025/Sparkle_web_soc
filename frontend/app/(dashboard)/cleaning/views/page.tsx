"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { Download, Lightbulb, Loader2, Lock, RotateCcw, Rotate3d, X } from "lucide-react";
import { PiecePicker } from "@/components/studio/PiecePicker";
import { PromptCard } from "@/components/studio/PromptCard";
import { ErrorBanner, RunButton } from "@/components/studio/ToolChrome";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { usePhotoPicker } from "@/components/studio/SinglePhotoUpload";
import { UploadSlotFace, uploadFrame } from "@/components/studio/UploadPrompt";
import { Lightbox } from "@/components/studio/Lightbox";
import {
  generateProductViews,
  refineImage,
  IMAGE_EDIT_MODELS,
  DEFAULT_IMAGE_EDIT_MODEL,
  toModelOptions,
  resolveModelId,
  type ImageEditModelId,
  type ProductViewCategory,
  type ProductViewId,
} from "@/lib/api";
import { compressImage, downloadImage, toEditableImage, editPreview } from "@/lib/image";
import { useGenerationWorkspace } from "@/lib/useGenerationWorkspace";
import { useAuth } from "@/lib/auth-context";
import { useModelQuality } from "@/lib/useModelQuality";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { PasteImages } from "@/components/studio/PasteImages";
import { cn } from "@/lib/utils";
import { ThumbImage } from "@/components/studio/ThumbImage";

const PERMISSION = "tool.cleaning.run";
const MODEL_OPTIONS = toModelOptions(IMAGE_EDIT_MODELS);

type View = { id: ProductViewId; label: string; hint: string; example?: string; key?: boolean };

/**
 * Each kind of piece is showcased from its own angles (ids as in the backend's
 * prompts/productViews.js). Within a kind, the views are ordered by how much
 * of the piece each one shows — so the best photo to generate the rest from
 * comes first — and `key` marks those that show enough to start from.
 *
 * For a ring:
 *  - 3/4 shows the stone's shape, the setting's height and the band at once;
 *  - front gives the stone and head exactly, but not how tall the setting is;
 *  - side gives the profile and gallery, but hides the stone's outline;
 *  - upright shows least — mostly the band and the stone edge-on.
 */
const CATEGORIES: { id: ProductViewCategory; label: string; views: View[] }[] = [
  {
    id: "ring",
    label: "Ring",
    views: [
      { id: "three-quarter", label: "3/4 angle", hint: "Classic hero angle", example: "/product-views/ring-three-quarter.jpg", key: true },
      { id: "front", label: "Front", hint: "Top-down, stone facing you", example: "/product-views/ring-front.jpg", key: true },
      { id: "side", label: "Side", hint: "Profile of the setting", example: "/product-views/ring-side.jpg" },
      { id: "upright", label: "Upright", hint: "Standing, through the band", example: "/product-views/ring-upright.jpg" },
    ],
  },
  {
    id: "bangle",
    label: "Bangle",
    views: [
      { id: "bangle-front", label: "Front", hint: "Lying flat, front facing you", example: "/product-views/bangle-front.jpg", key: true },
      { id: "bangle-angle", label: "Tilted 3/4", hint: "Set diagonally, inside showing", example: "/product-views/bangle-angle.jpg", key: true },
      { id: "bangle-side", label: "Side", hint: "Narrow profile of the band", example: "/product-views/bangle-side.jpg" },
      { id: "bangle-upright", label: "Upright", hint: "Standing, looking through it", example: "/product-views/bangle-upright.jpg" },
    ],
  },
  {
    id: "bracelet",
    label: "Bracelet",
    views: [
      { id: "bracelet-loop", label: "Clasp back", hint: "Fastened, front facing you", example: "/product-views/bracelet-loop.jpg", key: true },
      { id: "bracelet-straight", label: "Laid straight", hint: "Opened out in one line", example: "/product-views/bracelet-straight.jpg", key: true },
      { id: "bracelet-clasp", label: "Clasp front", hint: "Fastened, clasp facing you", example: "/product-views/bracelet-clasp.jpg", key: true },
    ],
  },
  {
    id: "necklace",
    label: "Necklace",
    views: [
      { id: "necklace-full", label: "Full", hint: "The whole necklace and its clasp", example: "/product-views/necklace-full.jpg", key: true },
      { id: "necklace-close", label: "Close-up", hint: "The front part, closer", example: "/product-views/necklace-close.jpg" },
    ],
  },
  {
    id: "earrings",
    label: "Earrings",
    views: [
      { id: "earring-pair", label: "Pair front", hint: "Both earrings facing you", example: "/product-views/earring-pair.jpg", key: true },
      { id: "earring-front-side", label: "Front + side", hint: "One face-on, one in profile", example: "/product-views/earring-front-side.jpg", key: true },
      { id: "earring-front-angle", label: "Front + 3/4", hint: "One face-on, one turned with its back", example: "/product-views/earring-front-angle.jpg", key: true },
    ],
  },
  {
    id: "pendant",
    label: "Pendant",
    views: [
      { id: "pendant-front", label: "Front", hint: "Hanging, facing you", example: "/product-views/pendant-front.jpg", key: true },
      { id: "pendant-side", label: "Side", hint: "Profile with the bail", example: "/product-views/pendant-side.jpg" },
    ],
  },
];

/** "3/4 angle or front", "a, b or c" — the views a run can start from, for the hints. */
function keyViewNames(views: View[]) {
  return views
    .filter((view) => view.key)
    .map((view) => view.label.toLowerCase())
    .join(", ")
    .replace(/, ([^,]*)$/, " or $1");
}

const REFINE_HINTS = ["Match the side stones to the front view", "Make the metal shinier", "Soften the shadow", "Show more of the band"];

/**
 * Product Views: the standard catalogue angles of one piece. The person drops
 * each photo they have into the box for its angle; every empty box is
 * generated from those photos — so a run covers front, side, upright and 3/4,
 * and only what is missing costs anything.
 */
export default function ProductViewsPage() {
  const { user } = useAuth();

  const [category, setCategory] = useState<ProductViewCategory>("ring");
  // View ids are unique across kinds, so switching kind and back keeps each kind's photos.
  const [photos, setPhotos] = useState<Partial<Record<ProductViewId, string>>>({});
  /** Empty boxes the person chose not to generate. */
  const [skipped, setSkipped] = useState<Partial<Record<ProductViewId, boolean>>>({});
  const [notes, setNotes] = useState("");
  const [model, setModel] = useState<ImageEditModelId>(DEFAULT_IMAGE_EDIT_MODEL);
  const [quality, setQuality] = useModelQuality(model);
  const [dropTarget, setDropTarget] = useState<ProductViewId | null>(null);
  /** The angles the latest run asked for — the boxes that spin while it works. */
  const [runViews, setRunViews] = useState<ProductViewId[]>([]);
  /** What came back, by angle. Kept across runs, so a second run only fills the gaps. */
  const [generated, setGenerated] = useState<Partial<Record<ProductViewId, string>>>({});
  /** The chat a result is refined in, opened from one box; null on the grid. */
  const [refining, setRefining] = useState<ProductViewId | null>(null);
  /**
   * Set once there are boxes to fill — a run started here, or a reopened one
   * whose angles were recorded. A thread from before they were stays in the chat.
   */
  const [ranHere, setRanHere] = useState(false);
  /** An example view opened full size. */
  const [example, setExample] = useState<string | null>(null);
  /** Which box the file picker — or the library — is filling. */
  const pickingFor = useRef<ProductViewId>("front");
  const picker = usePhotoPicker((file) => void place(pickingFor.current, file));

  const workspace = useGenerationWorkspace({
    tool: "cleaning",
    resumeLabel: "Generate views",
    onRefine: (body) => refineImage({ ...body, model, quality }),
    // A run reopened from History is laid back out in its boxes: each photo
    // where it was placed, each result in the box for its angle.
    onResume: ({ model: resumedModel, generations }) => {
      const resumed = resolveModelId(IMAGE_EDIT_MODELS, resumedModel);
      if (resumed) setModel(resumed);

      const runs = generations.filter((turn) => turn.productViews?.outputViews);
      if (runs.length === 0) return;
      const placedPhotos: Partial<Record<ProductViewId, string>> = {};
      const results: Partial<Record<ProductViewId, string>> = {};
      for (const turn of runs) {
        const { photoViews, outputViews } = turn.productViews!;
        photoViews.forEach((id, index) => {
          const url = turn.inputAssets[index]?.url;
          if (url) placedPhotos[id] = url;
        });
        outputViews!.forEach((id, index) => {
          const url = turn.outputAssets[index]?.url;
          if (url) results[id] = url;
        });
      }
      setCategory(runs[runs.length - 1].productViews!.category);
      setPhotos(placedPhotos);
      setGenerated(results);
      setRunViews(Object.keys(results) as ProductViewId[]);
      setRanHere(true);
    },
  });

  // A finished run drops each image into the box for its angle. Done while
  // rendering rather than in an effect, so the boxes never show a frame of
  // spinners after the results have already arrived.
  const [seenImages, setSeenImages] = useState(workspace.images);
  if (workspace.images !== seenImages) {
    setSeenImages(workspace.images);
    const tags = workspace.imageTags;
    if (tags) {
      setGenerated((current) => ({
        ...current,
        ...Object.fromEntries(tags.map((id, index) => [id, workspace.images[index]])),
      }));
    }
  }

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Image Cleaning" />;
  }

  async function place(view: ProductViewId, file: File | undefined) {
    if (!file || !file.type.startsWith("image/")) return;
    try {
      const image = await compressImage(file);
      setPhotos((current) => ({ ...current, [view]: image }));
    } catch (err) {
      workspace.setError(err instanceof Error ? err.message : "Could not read that file");
    }
  }

  function pick(view: ProductViewId) {
    pickingFor.current = view;
    picker.show();
  }

  const views = CATEGORIES.find((entry) => entry.id === category)!.views;
  const placed = views.filter((view) => photos[view.id]);
  // Every angle without a photo or a result is generated, unless the person skipped it.
  const toGenerate = views
    .filter((view) => !photos[view.id] && !generated[view.id] && !skipped[view.id])
    .map((view) => view.id);
  const busy = workspace.isGenerating;
  // A colleague's run, opened to read: nothing on it can be changed.
  const locked = busy || Boolean(workspace.readOnly);
  const readyCount = busy ? workspace.deliveredCount : 0;
  // The lesser angles alone show too little of the piece to rebuild it from.
  const hasKeyPhoto = placed.some((view) => view.key);
  const keyNames = keyViewNames(views);

  async function handleGenerate() {
    if (locked || !hasKeyPhoto || toGenerate.length === 0) return;
    const requested = toGenerate;
    // A photo put back from a reopened run is a stored url, sent as a
    // reference the backend fetches itself (see toEditableImage).
    let images: string[];
    try {
      images = await Promise.all(placed.map((view) => toEditableImage(photos[view.id]!)));
    } catch {
      workspace.setError("Could not load your photos — add them again");
      return;
    }
    setRunViews(requested);
    setRanHere(true);
    // The run plays out in the chat, like every other tool: results arrive on
    // the stage and can be refined there. "Back to views" returns to the boxes.
    setRefining(requested[0]);
    const preview = await editPreview(images[0]);
    workspace.generate(
      () =>
        generateProductViews({
          category,
          photos: placed.map((view, index) => ({ view: view.id, image: images[index] })),
          views: requested,
          notes: notes.trim() || undefined,
          model,
          quality,
          preview,
        }),
      {
        count: requested.length,
        prompt: `Generate views: ${requested.map((id) => views.find((view) => view.id === id)?.label).join(", ")}`,
        images,
      }
    );
  }

  function openRefine(view: ProductViewId) {
    workspace.setSelectedView(generated[view]!);
    setRefining(view);
  }

  /** Back from the chat: whichever image was showing there becomes that box's result. */
  function closeRefine() {
    const view = refining;
    const shown = workspace.displayImg;
    // Picking another angle's result in the chat isn't a refinement of this one.
    const isRunResult = shown ? Object.values(generated).includes(shown) : false;
    // Leaving mid-run: what's showing is a preview, and the run fills the boxes itself.
    if (view && shown && !isRunResult && !workspace.isGenerating) setGenerated((current) => ({ ...current, [view]: shown }));
    setRefining(null);
  }

  if (refining || workspace.status === "resuming" || (workspace.status === "done" && !ranHere)) {
    return (
      <GenerationResults
        workspace={workspace}
        modelOptions={MODEL_OPTIONS}
        modelValue={model}
        onModelChange={setModel}
        qualityValue={quality}
        onQualityChange={setQuality}
        hints={REFINE_HINTS}
        busyLabel="Refining…"
        resetLabel={refining ? "Back to views" : "New views"}
        onReset={refining ? closeRefine : undefined}
        downloadName="view.png"
        modelLabel={IMAGE_EDIT_MODELS.find((entry) => entry.id === model)?.label}
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ErrorBanner message={workspace.error} />

      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-4xl space-y-5">
          {picker.inputs}
          <PasteImages
            disabled={locked}
            onFiles={([image], box) => {
              // The box under the pointer, or the first empty one that is open: the lesser angles wait for a key photo.
              const open = views.filter((view) => view.key || hasKeyPhoto);
              const view = open.find((entry) => entry.id === box) ?? open.find((entry) => !photos[entry.id]);
              if (view) void place(view.id, image);
            }}
          />

          <p className="flex items-start gap-2 rounded-lg border border-gold/30 bg-gold/[0.08] px-3 py-2 text-[12px] leading-snug text-cream">
            <Lightbulb size={14} aria-hidden className="mt-px shrink-0 text-gold" />
            <span>
              <strong className="font-semibold">Don&apos;t rely on one view.</strong> Add more views of your jewellery so its details can be studied properly — the more you add, the better the results.
            </span>
          </p>

          {/* What kind of piece — each is showcased from its own angles. */}
          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Piece</h2>
            <PiecePicker pieces={CATEGORIES} value={category} onChange={setCategory} disabled={locked} className="grid-cols-6" />
          </section>

          <section className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Views</h2>
              <span className="text-[10px] text-faint">Add a {keyNames} photo — the empty views are generated from it</span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {views.map((view) => {
                const photo = photos[view.id];
                const result = !photo ? generated[view.id] : undefined;
                const pending = busy && runViews.includes(view.id);
                // Asked for last run but never came back — it's queued for the next one.
                const missed = !busy && !photo && !result && ranHere && runViews.includes(view.id);
                // The lesser angles only add detail to a key photo, so they open once there is one.
                const needsKey = !view.key && !hasKeyPhoto;
                const off = !photo && !result && !pending && skipped[view.id];
                // A skipped box drains to grey, so it reads as "won't be made" at a glance.
                const drained = off && "grayscale opacity-45";
                const status = photo
                  ? "Your photo"
                  : result
                    ? "Generated"
                    : pending
                      ? "Generating…"
                      : off
                        ? "Won't be generated"
                        : missed
                          ? "Didn't come out — try again"
                          : "Will be generated";
                return (
                  <div
                    key={view.id}
                    data-paste-box={view.id}
                    onDragOver={(event) => {
                      event.preventDefault();
                      // Refused here, or the browser would leave the page to open the dropped file.
                      if (locked || needsKey) event.dataTransfer.dropEffect = "none";
                      else setDropTarget(view.id);
                    }}
                    onDragLeave={() => setDropTarget(null)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDropTarget(null);
                      if (locked || needsKey) return;
                      void place(view.id, event.dataTransfer.files[0]);
                    }}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl border p-2.5 transition-colors",
                      dropTarget === view.id
                        ? "border-gold/50 bg-gold/[0.08]"
                        : off
                          ? "border-black/[0.08] bg-black/[0.03]"
                          : result
                            ? "border-gold/40 bg-gold/[0.06]"
                            : "border-white/[0.08] bg-surface-raised"
                    )}
                  >
                    <div
                      className={cn(
                        "relative aspect-square w-full overflow-hidden rounded-lg",
                        // Waiting for a photo: the same gold upload frame as every other upload.
                        photo || result || pending
                          ? "border border-white/[0.06] bg-white"
                          : needsKey
                            ? "border-2 border-dashed border-black/10 bg-black/[0.02]"
                            : uploadFrame({ dragging: dropTarget === view.id }),
                        // After the frame, so its colour transition doesn't replace the grey-out's.
                        "transition-[filter,opacity,border-color,background-color]",
                        drained
                      )}
                    >
                      {result ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setExample(result)}
                            aria-label={`Open the generated ${view.label.toLowerCase()} view`}
                            className="absolute inset-0"
                          >
                            <ThumbImage src={result} alt={`${view.label} — generated`} sizes="160px" className="object-contain" />
                          </button>
                          <div className="absolute right-1.5 top-1.5 flex gap-1">
                            <button
                              type="button"
                              onClick={() => void downloadImage(result, `${view.id}.png`)}
                              title="Download"
                              aria-label={`Download the ${view.label.toLowerCase()} view`}
                              className="flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/85 transition-colors hover:bg-black/75"
                            >
                              <Download size={12} />
                            </button>
                            {!locked && (
                              <button
                                type="button"
                                onClick={() => setGenerated((current) => ({ ...current, [view.id]: undefined }))}
                                title="Discard and generate again"
                                aria-label={`Discard the generated ${view.label.toLowerCase()} view`}
                                className="flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/85 transition-colors hover:bg-black/75"
                              >
                                <RotateCcw size={12} />
                              </button>
                            )}
                          </div>
                        </>
                      ) : pending ? (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gold/[0.06] text-gold">
                          <Loader2 size={18} className="animate-spin" />
                          <span className="text-[10px]">Generating…</span>
                        </div>
                      ) : photo ? (
                        <>
                          <ThumbImage src={photo} alt={`${view.label} — your photo`} sizes="160px" className="object-contain" />
                          <button
                            type="button"
                            hidden={locked}
                            onClick={() => setPhotos((current) => ({ ...current, [view.id]: undefined }))}
                            aria-label={`Remove the ${view.label.toLowerCase()} photo`}
                            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/85 transition-colors hover:bg-black/75"
                          >
                            <X size={12} />
                          </button>
                        </>
                      ) : needsKey ? (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-2 text-center text-faint">
                          <Lock size={16} aria-hidden />
                          <span className="text-[11px]">Add a key photo first</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => pick(view.id)}
                          className="flex h-full w-full flex-col items-center justify-center gap-1.5 disabled:pointer-events-none"
                        >
                          <UploadSlotFace label={view.key ? "Upload photo" : "Add for more detail"} />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1">
                      {/* What this angle looks like — tap for the full example. */}
                      {view.example && (
                        <button
                          type="button"
                          onClick={() => setExample(view.example!)}
                          title={`See an example ${view.label.toLowerCase()} view`}
                          aria-label={`See an example ${view.label.toLowerCase()} view`}
                          className={cn(
                            "relative h-8 w-8 shrink-0 overflow-hidden rounded-md border border-black/10 bg-white transition-[transform,filter,opacity] hover:scale-105",
                            drained
                          )}
                        >
                          <Image src={view.example} alt="" fill sizes="32px" className="object-contain" />
                        </button>
                      )}
                      <div className={cn("min-w-0 flex-1 transition-opacity", off && "opacity-60")}>
                        <p className="flex items-center gap-1 text-[11px] font-medium text-cream">
                          {view.label}
                          {view.key && (
                            <span className="rounded-full bg-gold/15 px-1.5 text-[8px] font-semibold uppercase leading-4 tracking-wide text-gold">
                              Key
                            </span>
                          )}
                        </p>
                        <p className={cn("truncate text-[10px]", result || pending ? "text-gold" : "text-faint")} title={status}>
                          {status}
                        </p>
                      </div>
                      {result ? (
                        !locked && (
                          <button
                            type="button"
                            onClick={() => openRefine(view.id)}
                            className="shrink-0 text-[10px] font-medium text-gold transition-colors hover:text-cream"
                          >
                            Refine
                          </button>
                        )
                      ) : !photo && !locked && (
                        <button
                          type="button"
                          onClick={() => setSkipped((current) => ({ ...current, [view.id]: !current[view.id] }))}
                          className="relative shrink-0 text-[10px] font-medium text-gold transition-colors after:absolute after:-inset-2 hover:text-cream"
                        >
                          {off ? "Generate" : "Skip"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="space-y-1">
            <PromptCard
              label={
                <>
                  Notes <span className="font-normal normal-case text-faint">(optional)</span>
                </>
              }
              value={notes}
              onChange={setNotes}
              rows={2}
              placeholder="Anything the photos don't make clear — the metal, the side stones, the band…"
              footerEnd={<InlineModelSelect models={IMAGE_EDIT_MODELS} value={model} onChange={setModel} showQuality quality={quality} onQualityChange={setQuality} />}
            />

            <RunButton
              onClick={handleGenerate}
              disabled={locked || !hasKeyPhoto || toGenerate.length === 0}
              icon={busy ? <Loader2 size={14} className="animate-spin" /> : <Rotate3d size={14} />}
            >
              {busy
                ? `Generating ${runViews.length > 1 ? `${runViews.length} views` : "the view"}… ${readyCount}/${runViews.length} ready`
                : workspace.readOnly
                  ? `${workspace.readOnly.ownerName ?? "A colleague"}'s views — read only`
                  : !hasKeyPhoto
                ? `Add a ${keyNames} photo to start`
                : toGenerate.length === 0
                  ? views.some((view) => generated[view.id])
                    ? "All views ready"
                    : "Nothing left to generate"
                  : `Generate ${toGenerate.length} view${toGenerate.length > 1 ? "s" : ""}`}
            </RunButton>
          </div>
        </div>
      </div>

      <Lightbox src={example} onClose={() => setExample(null)} />
    </div>
  );
}
