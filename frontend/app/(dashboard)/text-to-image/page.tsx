"use client";

import { useState } from "react";
import { ErrorBanner } from "@/components/studio/ToolChrome";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { OptionChips } from "@/components/studio/OptionChips";
import { AspectChips } from "@/components/studio/AspectChips";
import { JewelryBuilder } from "@/components/studio/JewelryBuilder";
import { ToolHeader } from "@/components/studio/ToolHeader";
import { ReferencePhotoField } from "@/components/studio/ReferencePhotoField";
import { TextDesignCard, useTextDesign } from "@/components/studio/TextDesign";
import { textToImage, refineTextToImage } from "@/lib/api";
import { ASPECTS, STYLES, type StyleId } from "@/lib/jewelryConfigurator";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";

const PERMISSION = "tool.text_to_image.run";

const REFINE_HINTS = [
  "Change metal to rose gold",
  "Make the center stone larger",
  "Add a halo of diamonds",
  "Brighter studio lighting",
];

export default function TextToImagePage() {
  const { user } = useAuth();

  const [style, setStyle] = useState<StyleId>("product-studio");
  const [spellIssueCount, setSpellIssueCount] = useState(0);
  const design = useTextDesign({ tool: "text_to_image", refine: refineTextToImage, keepsModel: true });
  const { workspace, reference, count, makingVariations } = design;

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Text to Image" />;
  }

  if (workspace.status !== "idle") {
    return (
      <GenerationResults
        workspace={workspace}
        picker={design.picker}
        hints={REFINE_HINTS}
        busyLabel={
          makingVariations
            ? `Designing ${count > 1 ? `${count} variations` : "a variation"}…`
            : `Generating ${count > 1 ? `${count} images` : "image"}…`
        }
        resetLabel="New image"
        downloadName="generated.png"
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ToolHeader />
      <ErrorBanner message={workspace.error} />

      <div className="flex flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        <JewelryBuilder builder={design.builder} subtitle="Select to build description" onClear={() => design.setPrompt("")} />

        <div className="flex-1 space-y-5 px-4 py-5 sm:px-6 md:overflow-y-auto md:px-4">
          <OptionChips label="Visual Style" options={STYLES} value={style} onChange={setStyle} />
          <AspectChips options={ASPECTS} value={design.aspect} onChange={design.setAspect} />

          <ReferencePhotoField photos={reference.photos} onPick={reference.pick} onChange={reference.setPhotos} />

          <TextDesignCard
            design={design}
            runLabel={(n) => (n > 1 ? `Generate ${n} images` : "Generate image")}
            redoLabel={(n) => (n > 1 ? `Recreate ${n} images` : "Recreate image")}
            onRun={(variations) => design.generate(textToImage, { style, variations })}
            onIssueCount={setSpellIssueCount}
            aside={
              spellIssueCount > 0 && (
                <span className="shrink-0 text-[10px] text-red-400/70">
                  {spellIssueCount} spelling{spellIssueCount > 1 ? "s" : ""}
                </span>
              )
            }
          />
        </div>
      </div>
    </div>
  );
}
