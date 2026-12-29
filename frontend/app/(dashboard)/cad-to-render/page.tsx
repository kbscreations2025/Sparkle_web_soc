"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Check, Loader2, RefreshCw, Sparkles, Upload, X } from "lucide-react";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { LibraryPicker } from "@/components/studio/LibraryPicker";
import { Lightbox } from "@/components/studio/Lightbox";
import { PiecePicker } from "@/components/studio/PiecePicker";
import { PromptCard } from "@/components/studio/PromptCard";
import { ErrorBanner, RunButton } from "@/components/studio/ToolChrome";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { UploadPrompt, uploadFrame } from "@/components/studio/UploadPrompt";
import {
  cadToRender,
  readCadDetails,
  refineCadRender,
  resolveModelId,
  toModelOptions,
  DEFAULT_SKETCH_TO_IMAGE_MODEL,
  SKETCH_TO_IMAGE_MODELS,
  type SketchToImageModelId,
} from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { CAD_NOTE_IDEAS } from "@/lib/ideas";
import { compressImage, makeThumbnail } from "@/lib/image";
import { useLibraryPicker } from "@/lib/library";
import { can } from "@/lib/permissions";
import { useGenerationWorkspace } from "@/lib/useGenerationWorkspace";
import { useModelQuality } from "@/lib/useModelQuality";
import { PasteImages } from "@/components/studio/PasteImages";
import { cn } from "@/lib/utils";

const PERMISSION = "tool.cad_to_render.run";
/** Sketch to Image's list: its models were chosen by how faithfully they follow a drawing. */
const MODELS = SKETCH_TO_IMAGE_MODELS;
const MODEL_OPTIONS = toModelOptions(MODELS);
/** The backend takes as many (routes/cadToRender.js). */
const MAX_SHEETS = 4;
/** Below this long edge a sheet of several views leaves its small stones a few pixels each, too few to count. */
const MIN_SHEET_SIDE = 1200;

/** The pieces and the views each is rendered in. Ids and labels as in the backend's prompts/cadToRender.js. */
const PIECES = [
  {
    id: "ring",
    label: "Ring",
    views: [
      { id: "ring-front", label: "Front", hint: "Stone facing you", example: "/product-views/plain-ring-front.jpg" },
      { id: "ring-upright", label: "Upright", hint: "Standing, through the band", example: "/product-views/plain-ring-upright.jpg" },
      { id: "ring-side", label: "Side", hint: "Profile of the setting", example: "/product-views/plain-ring-side.jpg" },
      { id: "ring-tilted", label: "Tilted 3/4", hint: "Leaning, seen from an angle", example: "/product-views/plain-ring-tilted.jpg" },
    ],
  },
  {
    id: "bridal",
    label: "Bridal set",
    views: [
      { id: "bridal-front", label: "Front", hint: "Both rings, facing you", example: "/product-views/ring-front.jpg" },
      { id: "bridal-upright", label: "Upright", hint: "Engagement ring only", example: "/product-views/ring-upright.jpg" },
      { id: "bridal-side", label: "Side", hint: "Both rings, in profile", example: "/product-views/ring-side.jpg" },
      { id: "bridal-tilted", label: "Tilted 3/4", hint: "Both rings, from an angle", example: "/product-views/ring-three-quarter.jpg" },
    ],
  },
  {
    id: "bangle",
    label: "Bangle",
    views: [
      { id: "bangle-front", label: "Front", hint: "Lying flat, front facing you", example: "/product-views/bangle-front.jpg" },
      { id: "bangle-upright", label: "Upright", hint: "Standing, looking through it", example: "/product-views/bangle-upright.jpg" },
      { id: "bangle-side", label: "Side", hint: "Narrow profile of the band", example: "/product-views/bangle-side.jpg" },
      { id: "bangle-angle", label: "Tilted 3/4", hint: "Set diagonally", example: "/product-views/bangle-angle.jpg" },
    ],
  },
  {
    id: "bracelet",
    label: "Bracelet",
    views: [
      { id: "bracelet-loop", label: "Clasp back", hint: "Fastened, front facing you", example: "/product-views/bracelet-loop.jpg" },
      { id: "bracelet-straight", label: "Laid straight", hint: "Opened out in one line", example: "/product-views/bracelet-straight.jpg" },
      { id: "bracelet-clasp", label: "Clasp front", hint: "Fastened, clasp facing you", example: "/product-views/bracelet-clasp.jpg" },
    ],
  },
  {
    id: "necklace",
    label: "Necklace",
    views: [
      { id: "necklace-full", label: "Full", hint: "The whole necklace", example: "/product-views/necklace-full.jpg" },
      { id: "necklace-close", label: "Close-up", hint: "The front part, closer", example: "/product-views/necklace-close.jpg" },
    ],
  },
  {
    id: "earrings",
    label: "Earrings",
    views: [
      { id: "earring-front-side", label: "Front + side", hint: "One face-on, one in profile", example: "/product-views/earring-front-side.jpg" },
      { id: "earring-pair", label: "Pair front", hint: "Both facing you", example: "/product-views/earring-pair.jpg" },
      { id: "earring-front-angle", label: "Front + 3/4", hint: "One face-on, one turned", example: "/product-views/earring-front-angle.jpg" },
    ],
  },
  {
    id: "pendant",
    label: "Pendant",
    views: [
      { id: "pendant-front", label: "Front", hint: "Hanging, facing you", example: "/product-views/pendant-front.jpg" },
      { id: "pendant-side", label: "Side", hint: "Profile with the bail", example: "/product-views/pendant-side.jpg" },
      { id: "pendant-angle", label: "3/4 angle", hint: "Turned a little", example: "/product-views/pendant-angle.jpg" },
    ],
  },
];

const REFINE_HINTS = ["Make it white gold", "Make it rose gold", "Make the metal shinier", "Soften the shadow"];

/**
 * Corel / CAD to Render: a CAD sheet in, finished product photos out, one per
 * view picked. The sheet already shows the piece from every side, so one is
 * enough; more are read as the same piece.
 */
export default function CadToRenderPage() {
  const { user } = useAuth();

  const [sheets, setSheets] = useState<string[]>([]);
  const [category, setCategory] = useState("ring");
  /** Views switched off. Ids are unique across pieces, so every piece keeps its own. */
  const [off, setOff] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  /** The counts the photos are held to: read off the drawing, then the jeweller's to correct. */
  const [details, setDetails] = useState("");
  const [unsure, setUnsure] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState("");
  /** The latest reading, so an earlier drawing's answer can't land on this one. */
  const latestRead = useRef(0);
  const [model, setModel] = useState<SketchToImageModelId>(DEFAULT_SKETCH_TO_IMAGE_MODEL);
  const [quality, setQuality] = useModelQuality(model);
  /** The size of the last drawing added, when it is too small to read well. */
  const [small, setSmall] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [enlarged, setEnlarged] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const library = useLibraryPicker(fileInput);

  const workspace = useGenerationWorkspace({
    tool: "cad_to_render",
    resumeLabel: "Render this CAD",
    onRefine: (body) => refineCadRender({ ...body, model, quality }),
    onResume: ({ model: resumed }) => {
      const found = resolveModelId(MODELS, resumed);
      if (found) setModel(found);
    },
  });

  async function read(images: string[]) {
    const mine = (latestRead.current += 1);
    setDetails("");
    setUnsure([]);
    setReadError("");
    setReading(images.length > 0);
    if (!images.length) return;
    const result = await readCadDetails(images);
    if (mine !== latestRead.current) return;
    setReading(false);
    if (result.status !== "success" || !result.details) {
      setReadError(result.message || "Could not read the drawing. Type the stone counts yourself.");
      return;
    }
    setDetails(result.details.join("\n"));
    setUnsure(result.unsure ?? []);
  }

  // Leaving the page drops whatever is still being read.
  useEffect(() => () => void (latestRead.current = -1), []);

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Corel / CAD to Render" />;
  }

  const { views } = PIECES.find((piece) => piece.id === category)!;
  const picked = views.filter((view) => !off.includes(view.id));

  async function accept(files: File[]) {
    const pictures = files.filter((file) => file.type.startsWith("image/"));
    if (!pictures.length) {
      // A .cdr, .3dm or .pdf: a browser can't show one, so nothing here could read it.
      if (files.length) workspace.setError("Add the drawing as a picture. Export it from Corel or your CAD program as JPG or PNG.");
      return;
    }
    try {
      const added = await Promise.all(pictures.map(compressImage));
      workspace.setError("");
      const next = [...sheets, ...added].slice(0, MAX_SHEETS);
      setSheets(next);
      void read(next);
      const { width, height } = await createImageBitmap(pictures[0]);
      setSmall(Math.max(width, height) < MIN_SHEET_SIDE ? `${width} × ${height}` : null);
    } catch (err) {
      workspace.setError(err instanceof Error ? err.message : "Could not read those files");
    }
  }

  async function handleGenerate() {
    if (!sheets.length || !picked.length || reading) return;
    const words = notes.trim();
    const preview = await makeThumbnail(sheets[0]);
    workspace.generate(
      () =>
        cadToRender({
          images: sheets,
          category,
          views: picked.map((view) => view.id),
          details: details.trim() || undefined,
          notes: words || undefined,
          model,
          quality,
          preview,
        }),
      {
        count: picked.length,
        prompt: `Render views: ${picked.map((view) => view.label).join(", ")}${words ? ` — ${words}` : ""}`,
        images: sheets,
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
        busyLabel="Rendering your CAD…"
        resetLabel="New render"
        downloadName="cad-render.png"
        modelLabel={MODELS.find((entry) => entry.id === model)?.label}
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ErrorBanner message={workspace.error} />

      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto grid max-w-5xl gap-5 lg:grid-cols-2">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              void accept([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
          <PasteImages onFiles={(images) => void accept(images)} />
          <LibraryPicker open={library.open} onClose={library.close} onFiles={accept} room={MAX_SHEETS - sheets.length} />

          <section className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">CAD drawing</h2>
              <span className="text-[10px] text-faint">The more sides it shows, the closer the photos</span>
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
                void accept([...event.dataTransfer.files]);
              }}
              className={cn("flex flex-1 flex-col rounded-xl p-3", uploadFrame({ dragging, filled: sheets.length > 0 }))}
            >
              {sheets.length === 0 ? (
                <button type="button" onClick={library.show} className="flex w-full flex-1 flex-col items-center justify-center gap-2 py-4 text-center">
                  <UploadPrompt
                    title="Upload your CAD drawing"
                    library={library.available}
                    action="Choose drawing"
                    hint="A sheet with the top, front, side and angled views works best. Measurements and notes can stay on it."
                    dragging={dragging}
                  />
                </button>
              ) : (
                <div className={cn("grid gap-2", sheets.length > 1 && "grid-cols-2")}>
                  {sheets.map((src, index) => (
                    <div key={src.slice(-32) + index} className="relative aspect-[4/3]">
                      <button type="button" onClick={() => setEnlarged(src)} aria-label={`Open drawing ${index + 1}`} className="absolute inset-0">
                        <Image src={src} alt={`CAD drawing ${index + 1}`} fill sizes="(min-width: 1024px) 500px, 100vw" className="rounded-lg border border-black/10 bg-white object-contain" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = sheets.filter((_, i) => i !== index);
                          setSheets(next);
                          void read(next);
                        }}
                        aria-label={`Remove drawing ${index + 1}`}
                        className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/85 transition-colors hover:bg-black/75"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  {sheets.length < MAX_SHEETS && (
                    <button
                      type="button"
                      onClick={library.show}
                      className={cn("flex min-h-14 items-center justify-center gap-1.5 rounded-lg px-2 text-center text-[11px] text-gold", uploadFrame())}
                    >
                      <Upload size={15} aria-hidden /> Another drawing of this piece
                    </button>
                  )}
                </div>
              )}
            </div>
            {small && sheets.length > 0 && (
              <p className="rounded-lg border border-gold/30 bg-gold/[0.08] px-3 py-2 text-[11px] leading-snug text-cream">
                This drawing is small ({small} pixels), so tiny stones may come out wrong in number. Export it at least {MIN_SHEET_SIDE} pixels wide for a closer match.
              </p>
            )}
          </section>

          <div className="min-w-0 space-y-5">
            <section className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Piece</h2>
              <PiecePicker pieces={PIECES} value={category} onChange={setCategory} className="grid-cols-4" />
            </section>

            <section className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Views you get</h2>
                <span className="text-[10px] text-faint">Tap to leave one out · one photo each</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {views.map((view) => {
                  const on = !off.includes(view.id);
                  return (
                    <button
                      key={view.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setOff((current) => (on ? [...current, view.id] : current.filter((id) => id !== view.id)))}
                      className={cn(
                        "relative flex items-center gap-2 rounded-xl border p-2 text-left transition-colors",
                        on ? "border-gold/50 bg-gold/[0.08]" : "border-black/[0.08] bg-surface-raised hover:border-gold/30"
                      )}
                    >
                      <span className={cn("relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-black/[0.06] bg-white", !on && "opacity-45 grayscale")}>
                        <Image src={view.example} alt="" fill sizes="56px" className="object-contain" />
                      </span>
                      <span className="min-w-0 pr-4">
                        <span className={cn("block text-[12px] font-medium", on ? "text-cream" : "text-muted")}>{view.label}</span>
                        <span className="block text-[10px] leading-tight text-faint">{view.hint}</span>
                      </span>
                      {on && <Check size={13} aria-hidden className="absolute right-2 top-2 text-gold" />}
                    </button>
                  );
                })}
              </div>
            </section>

            {sheets.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">Check these details</h2>
                  <button
                    type="button"
                    onClick={() => void read(sheets)}
                    disabled={reading}
                    className="flex items-center gap-1 text-[10px] font-medium text-gold transition-colors hover:text-cream disabled:opacity-40"
                  >
                    <RefreshCw size={10} aria-hidden /> Read again
                  </button>
                </div>
                {reading ? (
                  <p role="status" className="flex items-center gap-2 rounded-xl border border-black/[0.08] bg-surface-raised px-3 py-4 text-[12px] text-muted">
                    <Loader2 size={14} className="animate-spin text-gold" /> Counting the stones and prongs. This takes up to a minute.
                  </p>
                ) : (
                  <>
                    <textarea
                      value={details}
                      onChange={(event) => setDetails(event.target.value)}
                      maxLength={2000}
                      rows={Math.min(10, Math.max(4, details.split("\n").length))}
                      aria-label="Details every photo must match"
                      placeholder={"Halo: 16 round stones\nCentre prongs: 4, at 12, 3, 6 and 9 o'clock"}
                      className="w-full resize-y rounded-xl border border-black/10 bg-surface-raised px-3 py-2 text-[12px] leading-relaxed text-cream outline-none focus:border-gold/60"
                    />
                    {readError ? (
                      <p className="text-[11px] text-red-700">{readError}</p>
                    ) : (
                      <p className="text-[11px] leading-snug text-muted">
                        {unsure.length > 0 && (
                          <strong className="font-semibold text-cream">Count this yourself, it was hard to read: {unsure.join("; ")}. </strong>
                        )}
                        Every photo is made and checked against this list, so correct any number that is wrong.
                      </p>
                    )}
                  </>
                )}
              </section>
            )}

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
                placeholder="Only what differs from the drawing: white gold, a sapphire centre, matte finish…"
                ideas={CAD_NOTE_IDEAS}
                onPasteImage={(file) => accept([file])}
                footerEnd={<InlineModelSelect models={MODELS} value={model} onChange={setModel} showQuality quality={quality} onQualityChange={setQuality} />}
              />
              <RunButton onClick={handleGenerate} disabled={!sheets.length || !picked.length || reading} icon={<Sparkles size={14} />}>
                {!sheets.length
                  ? "Add your CAD drawing to start"
                  : reading
                  ? "Reading your drawing…"
                  : !picked.length
                    ? "Pick at least one view"
                    : `Render ${picked.length} view${picked.length > 1 ? "s" : ""}`}
              </RunButton>
            </div>
          </div>
        </div>
      </div>

      <Lightbox src={enlarged} onClose={() => setEnlarged(null)} />
    </div>
  );
}
