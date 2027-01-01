"use client";

import { useState } from "react";
import { ErrorBanner } from "@/components/studio/ToolChrome";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { Chip, OptionChips } from "@/components/studio/OptionChips";
import { AspectChips } from "@/components/studio/AspectChips";
import { JewelryBuilder } from "@/components/studio/JewelryBuilder";
import { ReferencePhotoField } from "@/components/studio/ReferencePhotoField";
import { TextDesignCard, useTextDesign } from "@/components/studio/TextDesign";
import { textToSketch, refineOn } from "@/lib/api";
import { ASPECTS, SKETCH_STYLES, type SketchStyleId } from "@/lib/jewelryConfigurator";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";

const PERMISSION = "tool.text_to_sketch.run";
const refineSketch = refineOn<string>("/api/text-to-sketch");

const REFINE_HINTS = [
  "Add more shading and depth",
  "Make the center stone larger",
  "Add a diamond halo",
  "Sharpen the linework and detail",
];

/** Optional angles to lay out side by side in a single sketch sheet. */
const VIEW_OPTIONS = [
  { id: "front", label: "Front view" },
  { id: "side", label: "Side view" },
  { id: "top", label: "Top view" },
  { id: "bottom", label: "Bottom view" },
  { id: "back", label: "Back view" },
  { id: "three-quarter", label: "3/4 perspective" },
  { id: "detail", label: "Close-up detail" },
] as const;
type ViewId = (typeof VIEW_OPTIONS)[number]["id"];

/** Empty when no views are picked, so the prompt is exactly what it was before. */
function viewsInstruction(views: ViewId[]) {
  if (views.length === 0) return "";
  const labels = VIEW_OPTIONS.filter((v) => views.includes(v.id)).map((v) => v.label.toLowerCase());
  // Ends on "view", which is how the server knows it is the only one wanted (prompts/intent.js firstViewNote).
  if (labels.length === 1) return `show the piece in this one view only: ${labels[0].replace(/ view$/, "")} view`;
  return `show the same piece in a single image as a multi-view design sheet with these views arranged neatly side by side: ${labels.join(", ")}`;
}

export default function TextToSketchPage() {
  const { user } = useAuth();

  const [style, setStyle] = useState<SketchStyleId>("pencil");
  const [views, setViews] = useState<ViewId[]>([]);

  function toggleView(id: ViewId) {
    setViews((current) => (current.includes(id) ? current.filter((v) => v !== id) : [...current, id]));
  }

  const design = useTextDesign({ tool: "text_to_sketch", refine: refineSketch });
  const { workspace, reference, count, makingVariations } = design;
  const promptWithViews = [design.description, viewsInstruction(views)].filter(Boolean).join(", ");

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Text to Sketch" />;
  }

  if (workspace.status !== "idle") {
    return (
      <GenerationResults
        workspace={workspace}
        picker={design.picker}
        hints={REFINE_HINTS}
        busyLabel={
          makingVariations
            ? `Sketching ${count > 1 ? `${count} variations` : "a variation"}…`
            : `Sketching ${count > 1 ? `${count} designs` : "your design"}…`
        }
        resetLabel="New sketch"
        downloadName="sketch.png"
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ErrorBanner message={workspace.error} />

      <div className="flex flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        <JewelryBuilder builder={design.builder} subtitle="Select to build the design brief" onClear={() => design.setPrompt("")} />

        {/* ── Sketch options ── */}
        <div className="flex-1 space-y-5 px-4 py-5 sm:px-6 md:overflow-y-auto md:px-7">
          <OptionChips label="Sketch Style" options={SKETCH_STYLES} value={style} onChange={setStyle} />
          <AspectChips options={ASPECTS} value={design.aspect} onChange={design.setAspect} />

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-cream">
              Views <span className="font-normal normal-case tracking-normal text-muted">(optional, shown in one image)</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {VIEW_OPTIONS.map((option) => (
                <Chip key={option.id} label={option.label} active={views.includes(option.id)} onClick={() => toggleView(option.id)} />
              ))}
            </div>
          </div>

          <ReferencePhotoField photos={reference.photos} onPick={reference.pick} onChange={reference.setPhotos} />

          <TextDesignCard
            design={design}
            sent={promptWithViews}
            runLabel={(n) => (n > 1 ? `Sketch ${n} designs` : "Sketch design")}
            redoLabel={(n) => (n > 1 ? `Redraw ${n} sketches` : "Redraw as sketch")}
            onRun={(variations) => design.generate(textToSketch, { style, variations, sent: promptWithViews })}
          />
        </div>
      </div>
    </div>
  );
}
