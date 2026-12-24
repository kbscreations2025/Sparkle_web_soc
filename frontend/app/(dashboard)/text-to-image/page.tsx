"use client";

import { useState } from "react";
import { useStoredImageCount } from "@/lib/useStoredImageCount";
import { Sparkles, Wand2 } from "lucide-react";
import { ImageCountSelector } from "@/components/studio/ImageCountSelector";
import { PromptCard } from "@/components/studio/PromptCard";
import { ErrorBanner, RunButton } from "@/components/studio/ToolChrome";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { OptionChips } from "@/components/studio/OptionChips";
import { AspectChips } from "@/components/studio/AspectChips";
import { JewelryBuilder, JewelrySelectionChips, useJewelryBuilder } from "@/components/studio/JewelryBuilder";
import { ToolHeader } from "@/components/studio/ToolHeader";
import { ReferencePhotoField, useReferencePhoto } from "@/components/studio/ReferencePhotoField";
import {
  textToImage,
  refineTextToImage,
  resolveModelId,
  OPTIONAL_IMAGE_MODELS,
  DEFAULT_OPTIONAL_IMAGE_MODEL,
  toModelOptions,
  type OptionalImageModelId,
} from "@/lib/api";
import {
  ASPECTS,
  STYLES,
  TEXT_COUNT_OPTIONS,
  DEFAULT_IMAGE_COUNT,
  type AspectId,
  type StyleId,
} from "@/lib/jewelryConfigurator";
import { descriptionIdeas } from "@/lib/ideas";
import { useGenerationWorkspace } from "@/lib/useGenerationWorkspace";
import { useAuth } from "@/lib/auth-context";
import { useModelQuality } from "@/lib/useModelQuality";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";

const PERMISSION = "tool.text_to_image.run";
const MODEL_OPTIONS = toModelOptions(OPTIONAL_IMAGE_MODELS);

const REFINE_HINTS = [
  "Change metal to rose gold",
  "Make the center stone larger",
  "Add a halo of diamonds",
  "Brighter studio lighting",
];

export default function TextToImagePage() {
  const { user } = useAuth();

  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState<StyleId>("product-studio");
  const [aspect, setAspect] = useState<AspectId>("square");
  const [model, setModel] = useState<OptionalImageModelId>(DEFAULT_OPTIONAL_IMAGE_MODEL);
  const [quality, setQuality] = useModelQuality(model);
  // Remembered in this browser until changed — see useStoredImageCount.
  const [count, setCount] = useStoredImageCount("text", TEXT_COUNT_OPTIONS, DEFAULT_IMAGE_COUNT);
  const [spellIssueCount, setSpellIssueCount] = useState(0);

  const builder = useJewelryBuilder();
  const workspace = useGenerationWorkspace({
    tool: "text_to_image",
    onRefine: (body) => refineTextToImage({ ...body, model, quality }),
    // Reopening a thread puts the picker back on whatever it was last run on,
    // so a refinement continues on the same model rather than silently
    // switching to this page's default.
    onResume: ({ model: resumed }) => {
      const id = resolveModelId(OPTIONAL_IMAGE_MODELS, resumed);
      if (id) setModel(id);
    },
  });
  /** An optional photo to start the design from, separate from chat attachments. */
  const reference = useReferencePhoto(workspace.setError);
  /** Which button started the run — "Make variations" or the plain generate — for the waiting label. */
  const [makingVariations, setMakingVariations] = useState(false);

  // The builder and the free text are independent: either can be used alone,
  // and typing never clobbers a selection or the other way round.
  const finalDescription = [builder.text, prompt.trim()].filter(Boolean).join(", ");

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Text to Image" />;
  }

  /**
   * With a reference photo there are two ways to go: apply the brief to that
   * design ("Generate image"), or grow new design options out of it ("Make
   * variations"). Without one, only the first.
   */
  function handleGenerate(variations = false) {
    const designVariations = variations && Boolean(reference.photo);
    setMakingVariations(designVariations);
    workspace.generate(
      () =>
        textToImage({
          prompt: finalDescription,
          model,
          quality,
          style,
          aspect,
          count,
          referenceImage: reference.photos.length ? reference.photos : undefined,
          trends: builder.trendCuesFor(count),
          designVariations,
        }),
      { count, prompt: finalDescription, images: reference.photos }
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
        busyLabel={
          makingVariations
            ? `Designing ${count > 1 ? `${count} variations` : "a variation"}…`
            : `Generating ${count > 1 ? `${count} images` : "image"}…`
        }
        resetLabel="New image"
        downloadName="generated.png"
        modelLabel={OPTIONAL_IMAGE_MODELS.find((entry) => entry.id === model)?.label}
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ToolHeader />
      <ErrorBanner message={workspace.error} />

      <div className="flex flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        <JewelryBuilder builder={builder} subtitle="Select to build description" onClear={() => setPrompt("")} />

        <div className="flex-1 space-y-5 px-4 py-5 sm:px-6 md:overflow-y-auto md:px-4">
          <OptionChips label="Visual Style" options={STYLES} value={style} onChange={setStyle} />
          <AspectChips options={ASPECTS} value={aspect} onChange={setAspect} />

          <ReferencePhotoField photos={reference.photos} onPick={reference.pick} onChange={reference.setPhotos} />

          <div className="space-y-1">
            <PromptCard
              label="Description"
              value={prompt}
              onChange={setPrompt}
              rows={4}
              // Phrased without a direction: the builder is to the left on a
              // desktop and above on a phone.
              placeholder="Tap for ideas, type freely, or pick options in the Jewellery Builder…"
              ideas={descriptionIdeas(finalDescription, Boolean(reference.photo))}
              // A pasted photo is the reference photo, not text — same as
              // "Start from a photo", just without leaving the keyboard.
              onPasteImage={reference.pick}
              onIssueCount={setSpellIssueCount}
              topSlot={builder.selectedCount > 0 ? <JewelrySelectionChips builder={builder} /> : undefined}
              aside={
                spellIssueCount > 0 && (
                  <span className="shrink-0 text-[10px] text-red-400/70">
                    {spellIssueCount} spelling{spellIssueCount > 1 ? "s" : ""}
                  </span>
                )
              }
              footerStart={<ImageCountSelector count={count} onChange={setCount} options={TEXT_COUNT_OPTIONS} />}
              footerEnd={<InlineModelSelect models={OPTIONAL_IMAGE_MODELS} value={model} onChange={setModel} showQuality quality={quality} onQualityChange={setQuality} />}
            />

            {reference.photo ? (
              // With a reference: change this design, or design new options from it.
              <div className="flex gap-2">
                <RunButton onClick={() => handleGenerate(false)} icon={<Wand2 size={14} />} className="flex-1">
                  {finalDescription
                    ? count > 1
                      ? `Generate ${count} images`
                      : "Generate image"
                    : count > 1
                      ? `Recreate ${count} images`
                      : "Recreate image"}
                </RunButton>
                <RunButton
                  onClick={() => handleGenerate(true)}
                  icon={<Sparkles size={14} />}
                  className="flex-1 bg-transparent hover:bg-gold/10"
                >
                  {count > 1 ? `Make ${count} variations` : "Make a variation"}
                </RunButton>
              </div>
            ) : (
              <RunButton
                onClick={() => handleGenerate(false)}
                // Nothing to work from yet: the builder starts empty.
                disabled={!finalDescription}
                icon={<Wand2 size={14} />}
              >
                {count > 1 ? `Generate ${count} images` : "Generate image"}
              </RunButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
