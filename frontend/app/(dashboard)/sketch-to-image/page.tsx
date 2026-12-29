"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { Pencil, PenTool, Sparkles, Upload, X } from "lucide-react";
import { ImageCountSelector } from "@/components/studio/ImageCountSelector";
import { PromptCard } from "@/components/studio/PromptCard";
import { ErrorBanner, RunButton } from "@/components/studio/ToolChrome";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { InlineDropdown } from "@/components/studio/InlineDropdown";
import { ImagePreviewLayer, type PreviewImage } from "@/components/studio/ImagePreviewLayer";
import { LibraryPicker } from "@/components/studio/LibraryPicker";
import { SketchPad } from "@/components/studio/SketchPad";
import { UploadPrompt, uploadFrame } from "@/components/studio/UploadPrompt";
import {
  sketchToImage,
  refineSketchToImage,
  SKETCH_TO_IMAGE_MODELS,
  DEFAULT_SKETCH_TO_IMAGE_MODEL,
  toModelOptions,
  type SketchDrawingType,
  type SketchToImageModelId,
} from "@/lib/api";
import { PHOTO_COUNT_OPTIONS, DEFAULT_PHOTO_COUNT } from "@/lib/jewelryConfigurator";
import { useStoredImageCount } from "@/lib/useStoredImageCount";
import { compressImage, makeThumbnail } from "@/lib/image";
import { useLibraryPicker } from "@/lib/library";
import { SKETCH_NOTE_IDEAS } from "@/lib/ideas";
import { useGenerationWorkspace } from "@/lib/useGenerationWorkspace";
import { useAuth } from "@/lib/auth-context";
import { useModelQuality } from "@/lib/useModelQuality";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { PasteImages } from "@/components/studio/PasteImages";
import { cn } from "@/lib/utils";

const PERMISSION = "tool.sketch_to_image.run";
const MODEL_OPTIONS = toModelOptions(SKETCH_TO_IMAGE_MODELS);

/** Several views of one piece go to the model together, so it sees the whole design. */
const MAX_SKETCHES = 6;

/**
 * What the upload is — each gets its own prompt. A hand sketch comes back as
 * one photograph of the piece; a CAD sheet as the same sheet made real, every
 * view where it is drawn, measurements removed. Hand sketch is the default:
 * the CAD prompt turned a hand-drawn pendant into a two-view sheet.
 */
const DRAWING_TYPES: readonly { value: SketchDrawingType; label: string; short: string; title: string }[] = [
  { value: "sketch", label: "Hand sketch", short: "Sketch", title: "A drawing of the piece — rendered as one product photo" },
  { value: "cad", label: "CAD sheet", short: "CAD", title: "A technical sheet — every view kept as drawn, measurements removed" },
];

/** The drawing-type pills, styled like the Images / Model / Quality groups. */
function DrawingTypeSelector({
  value,
  onChange,
  disabled,
  className,
}: {
  value: SketchDrawingType;
  onChange: (value: SketchDrawingType) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Drawing type"
      className={cn(
        "flex flex-col items-start gap-1 rounded-lg border border-white/[0.07] bg-white/[0.04] px-2 py-1",
        className
      )}
    >
      <span className="text-[8px] font-semibold uppercase leading-none tracking-wide text-faint">Drawing</span>
      <div className="flex gap-1">
        {DRAWING_TYPES.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              disabled={disabled}
              title={option.title}
              className={cn(
                "flex h-5 items-center rounded-md px-1.5 text-[10px] font-medium whitespace-nowrap transition-colors disabled:opacity-40",
                active ? "bg-gold/15 text-gold" : "text-muted hover:bg-white/[0.06] hover:text-cream"
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const REFINE_HINTS = [
  "Add more diamond sparkle",
  "Make the metal shinier",
  "Brighten the background",
  "Add a halo of diamonds",
];

/** Below this long edge, small stones are only a few pixels and get lost. */
const MIN_SKETCH_SIDE = 800;

function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve({ w: Infinity, h: Infinity });
    img.src = src;
  });
}

export default function SketchToImagePage() {
  const { user } = useAuth();

  const [sketches, setSketches] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [model, setModel] = useState<SketchToImageModelId>(DEFAULT_SKETCH_TO_IMAGE_MODEL);
  const [quality, setQuality] = useModelQuality(model);
  // Not remembered between visits on purpose: a CAD choice left on would turn
  // the next hand sketch into a multi-view sheet without anyone noticing.
  const [drawingType, setDrawingType] = useState<SketchDrawingType>("sketch");
  const isCad = drawingType === "cad";
  // Shared with the other photo tools — see useStoredImageCount.
  const [count, setCount] = useStoredImageCount("photo", PHOTO_COUNT_OPTIONS, DEFAULT_PHOTO_COUNT);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<PreviewImage | null>(null);
  /** Whether the blank drawing sheet is open, for a design with no sketch to upload. */
  const [drawing, setDrawing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // A sketch made in Text to Sketch can be rendered without saving it first.
  const library = useLibraryPicker(fileInput);
  const [smallWarning, setSmallWarning] = useState<string | null>(null);

  const workspace = useGenerationWorkspace({
    tool: "sketch_to_image",
    resumeLabel: "Render this sketch",
    // The drawing type rides along for a turn that re-renders the sketch itself.
    onRefine: (body) => refineSketchToImage({ ...body, model, quality, drawingType }),
    // A reopened thread goes on as it was rendered: its latest turn that says
    // so. Turns from before the type was recorded read as hand sketches.
    onResume: ({ generations }) => {
      const recorded = [...generations].reverse().find((turn) => turn.drawingType)?.drawingType;
      setDrawingType(recorded === "cad" ? "cad" : "sketch");
    },
  });

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Sketch to Image" />;
  }

  async function accept(files: File[]) {
    if (files.length === 0) return;
    try {
      const compressed = await Promise.all(files.map(compressImage));
      setSketches((current) => [...current, ...compressed].slice(0, MAX_SKETCHES));

      // Small stones are a few pixels in a small image — the model can't count
      // what it can't see. Warn rather than block: it still renders.
      const sizes = await Promise.all(compressed.map(imageSize));
      const smallest = sizes.reduce((min, s) => (Math.max(s.w, s.h) < Math.max(min.w, min.h) ? s : min), sizes[0]);
      setSmallWarning(
        smallest && Math.max(smallest.w, smallest.h) < MIN_SKETCH_SIDE
          ? `This sketch is very small (${smallest.w}×${smallest.h}px), so fine details like small diamonds may not be reproduced accurately. For best results upload a clear photo or scan at least ${MIN_SKETCH_SIDE}px wide.`
          : null
      );
    } catch (err) {
      workspace.setError(err instanceof Error ? err.message : "Could not read those files");
    }
  }

  async function handleGenerate() {
    if (sketches.length === 0) return;
    const preview = await makeThumbnail(sketches[0]);
    workspace.generate(
      () =>
        sketchToImage({ images: sketches, description: notes.trim() || undefined, model, quality, count, drawingType, preview }),
      {
        count,
        prompt:
          notes.trim() ||
          (isCad
            ? "Render this CAD sheet"
            : `Render ${sketches.length > 1 ? `${sketches.length} sketch views` : "this sketch"}`),
        images: sketches,
      }
    );
  }

  if (workspace.status !== "idle") {
    return (
      <GenerationResults
        workspace={workspace}
        modelOptions={MODEL_OPTIONS}
        modelValue={model}
        onModelChange={setModel}
        qualityValue={quality}
        onQualityChange={setQuality}
        hints={REFINE_HINTS}
        busyLabel={`Rendering ${count > 1 ? `${count} images` : "your sketch"}…`}
        resetLabel="New render"
        downloadName="render.png"
        modelLabel={SKETCH_TO_IMAGE_MODELS.find((entry) => entry.id === model)?.label}
        // Switch here, pick your sketch in the thread and send, to render it the other way.
        composerControls={
          <InlineDropdown
            label="Drawing"
            value={drawingType}
            onChange={setDrawingType}
            options={DRAWING_TYPES.map((option) => ({ value: option.value, label: option.short, hint: option.title }))}
            align="right"
            panelClassName="w-[120px]"
          />
        }
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ErrorBanner message={workspace.error} />

      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              accept(event.target.files ? [...event.target.files] : []);
              event.target.value = "";
            }}
          />
          <PasteImages onFiles={(images) => void accept(images)} />
          <LibraryPicker
            open={library.open}
            onClose={library.close}
            onFiles={accept}
            room={Math.max(0, MAX_SKETCHES - sketches.length)}
          />

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Sketches</h2>
              <span className="text-[10px] text-faint">
                {sketches.length}/{MAX_SKETCHES}
              </span>
            </div>

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                accept([...event.dataTransfer.files]);
              }}
              className={cn("rounded-xl p-3", uploadFrame({ dragging, filled: sketches.length > 0 }))}
            >
              {sketches.length === 0 ? (
                <div className="flex w-full flex-col items-center justify-center gap-3 py-6">
                  <button
                    type="button"
                    onClick={library.show}
                    className="flex w-full flex-col items-center justify-center gap-2 text-center"
                  >
                    <UploadPrompt
                      title={isCad ? "Upload your CAD sheet" : "Upload your sketches"}
                      library={library.available}
                      action={isCad ? "Choose sheet" : "Choose sketches"}
                      hint={
                        isCad
                          ? "A CAD sheet comes back as the same sheet, photoreal — every view kept, measurements removed."
                          : `Add up to ${MAX_SKETCHES} views of the same piece — they are rendered as one design.`
                      }
                      dragging={dragging}
                    />
                  </button>

                  {/* The other way in: no sketch to upload, so draw one. */}
                  <div className="flex items-center gap-3 text-[10px] uppercase tracking-widest text-faint">
                    <span className="h-px w-8 bg-white/10" /> or <span className="h-px w-8 bg-white/10" />
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawing(true)}
                    className="flex min-h-9 items-center gap-2 rounded-lg border border-white/[0.10] bg-white/[0.04] px-3 text-[11px] font-medium text-cream transition-colors hover:border-gold/30 hover:text-gold"
                  >
                    <PenTool size={13} /> Draw it myself
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                  {sketches.map((src, index) => (
                    <div key={src.slice(-32) + index} className="group relative aspect-square">
                      {/* Open a view to inspect it, or to mark up what the render
                          should pick out of the drawing. */}
                      <button
                        type="button"
                        onClick={() => setPreview({ src, key: String(index) })}
                        title={`Preview or annotate sketch ${index + 1}`}
                        className="absolute inset-0 block"
                      >
                        <Image
                          src={src}
                          alt={`Sketch ${index + 1}`}
                          fill
                          sizes="120px"
                          className="rounded-lg border border-white/10 bg-white object-cover transition-colors group-hover:border-gold/40"
                        />
                        <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 touch:inset-auto touch:bottom-1 touch:right-1 touch:h-6 touch:w-6 touch:rounded-full touch:bg-black/55 touch:opacity-100">
                          <Pencil size={13} className="text-white" />
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSketches((current) => current.filter((_, i) => i !== index))}
                        aria-label={`Remove sketch ${index + 1}`}
                        className="absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white/80 transition-colors hover:text-white"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}

                  {sketches.length < MAX_SKETCHES && (
                    <>
                      <button
                        type="button"
                        onClick={library.show}
                        title="Upload another view"
                        aria-label="Upload another view"
                        className={cn("flex aspect-square items-center justify-center rounded-lg text-gold", uploadFrame())}
                      >
                        <Upload size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawing(true)}
                        title="Draw another view"
                        className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-white/[0.12] text-faint transition-colors hover:border-gold/30 hover:text-gold"
                      >
                        <PenTool size={15} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {smallWarning && sketches.length > 0 && (
              <p className="rounded-lg border border-gold/25 bg-gold/[0.08] px-3 py-2 text-[11px] text-gold">{smallWarning}</p>
            )}
          </section>

          <div className="space-y-1">
            <PromptCard
              label={
                <>
                  Jeweller Notes <span className="font-normal normal-case text-faint">(optional)</span>
                </>
              }
              value={notes}
              onChange={setNotes}
              placeholder="Tap for ideas, or add what the sketch doesn't show: metal, stones, finish…"
              ideas={SKETCH_NOTE_IDEAS}
              // A pasted photo is another sketch view, not text — same as
              // dropping it on the uploader, just without leaving the keyboard.
              onPasteImage={(file) => accept([file])}
              footerStart={<ImageCountSelector count={count} onChange={setCount} options={PHOTO_COUNT_OPTIONS} />}
              footerEnd={<InlineModelSelect models={SKETCH_TO_IMAGE_MODELS} value={model} onChange={setModel} showQuality quality={quality} onQualityChange={setQuality} />}
            />

            {/* The drawing type picks the prompt, so it sits beside the button
                that runs it. On a very narrow screen the button drops below. */}
            <div className="flex flex-wrap items-stretch gap-2">
              <DrawingTypeSelector
                value={drawingType}
                onChange={setDrawingType}
                className="justify-center rounded-xl px-2.5"
              />
              <RunButton
                onClick={handleGenerate}
                disabled={sketches.length === 0}
                icon={<Sparkles size={14} />}
                className="w-auto min-w-40 flex-1"
              >
                {/* Names what will run, so the toggle beside it reads as part of the action. */}
                {isCad ? "Render CAD sheet" : "Render sketch"}
                {count > 1 && <span className="font-normal opacity-70">×{count}</span>}
              </RunButton>
            </div>
          </div>
        </div>
      </div>

      {drawing && (
        <SketchPad
          onClose={() => setDrawing(false)}
          onDone={(dataUrl) => {
            // Joins the uploaded views rather than replacing them: a drawing is
            // just another view of the same piece.
            setSketches((current) => [...current, dataUrl].slice(0, MAX_SKETCHES));
            setDrawing(false);
          }}
        />
      )}

      <ImagePreviewLayer
        preview={preview}
        onClose={() => setPreview(null)}
        onSave={(marked, key) =>
          setSketches((current) => current.map((src, index) => (index === Number(key) ? marked : src)))
        }
        downloadName="sketch.jpg"
      />
    </div>
  );
}
