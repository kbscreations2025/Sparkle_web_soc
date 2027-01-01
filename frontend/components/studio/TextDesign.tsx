"use client";

import { useState, type ReactNode } from "react";
import { Sparkles, Wand2 } from "lucide-react";
import { ImageCountSelector } from "@/components/studio/ImageCountSelector";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { JewelrySelectionChips, useJewelryBuilder } from "@/components/studio/JewelryBuilder";
import { PromptCard } from "@/components/studio/PromptCard";
import { useReferencePhoto } from "@/components/studio/ReferencePhotoField";
import { RunButton } from "@/components/studio/ToolChrome";
import {
  resolveModelId,
  OPTIONAL_IMAGE_MODELS,
  DEFAULT_OPTIONAL_IMAGE_MODEL,
  type ApiResult,
  type QueuedResult,
  type TrendCue,
} from "@/lib/api";
import { descriptionIdeas } from "@/lib/ideas";
import { TEXT_COUNT_OPTIONS, DEFAULT_IMAGE_COUNT, type AspectId } from "@/lib/jewelryConfigurator";
import { useGenerationWorkspace, type RefineRequest } from "@/lib/useGenerationWorkspace";
import { useModelPicker } from "@/lib/useModelPicker";
import { useStoredImageCount } from "@/lib/useStoredImageCount";

/** What a text tool's request carries, whichever tool it is. */
type DesignRequest<TStyle> = {
  prompt: string;
  model: string;
  quality: string;
  style: TStyle;
  aspect: AspectId;
  count: number;
  referenceImage?: string[];
  trends: TrendCue[];
  designVariations: boolean;
};

/**
 * A design written out rather than photographed — what Text to Image and
 * Text to Sketch have in common: the Jewellery Builder, free text, optional
 * reference photos, the shape, how many, and the run itself. Each page keeps
 * its own styles, its own words and its own request.
 */
export function useTextDesign({
  tool,
  refine,
  keepsModel = false,
}: {
  tool: string;
  refine: (body: RefineRequest & { model: string; quality: string }) => Promise<ApiResult<QueuedResult>>;
  /**
   * Reopening a thread puts the picker back on whatever it was last run on,
   * so a refinement continues on the same model rather than silently
   * switching to the default.
   */
  keepsModel?: boolean;
}) {
  const [prompt, setPrompt] = useState("");
  const [aspect, setAspect] = useState<AspectId>("square");
  const picker = useModelPicker(OPTIONAL_IMAGE_MODELS, DEFAULT_OPTIONAL_IMAGE_MODEL);
  const { value: model, quality } = picker;
  // Remembered in this browser until changed — see useStoredImageCount.
  const [count, setCount] = useStoredImageCount("text", TEXT_COUNT_OPTIONS, DEFAULT_IMAGE_COUNT);

  const builder = useJewelryBuilder();
  const workspace = useGenerationWorkspace({
    tool,
    onRefine: (body) => refine({ ...body, model, quality }),
    onResume: ({ model: resumed }) => {
      const id = keepsModel && resolveModelId(OPTIONAL_IMAGE_MODELS, resumed);
      if (id) picker.onChange(id);
    },
  });
  /** Optional photos to start the design from, separate from chat attachments. */
  const reference = useReferencePhoto(workspace.setError);
  /** Which button started the run — "Make variations" or the plain one — for the waiting label. */
  const [makingVariations, setMakingVariations] = useState(false);

  // The builder and the free text are independent: either can be used alone,
  // and typing never clobbers a selection or the other way round.
  const description = [builder.text, prompt.trim()].filter(Boolean).join(", ");

  /**
   * With a reference photo there are two ways to go: apply the brief to that
   * design, or grow new design options out of it ("Make variations"). Without
   * one, only the first. `sent` is the description plus whatever the page adds.
   */
  function generate<TStyle>(
    send: (body: DesignRequest<TStyle>) => Promise<ApiResult<QueuedResult>>,
    { style, variations, sent = description }: { style: TStyle; variations: boolean; sent?: string }
  ) {
    const designVariations = variations && Boolean(reference.photo);
    setMakingVariations(designVariations);
    workspace.generate(
      () =>
        send({
          prompt: sent,
          model,
          quality,
          style,
          aspect,
          count,
          referenceImage: reference.photos.length ? reference.photos : undefined,
          trends: builder.trendCuesFor(count),
          designVariations,
        }),
      { count, prompt: description, images: reference.photos }
    );
  }

  return {
    prompt, setPrompt, aspect, setAspect, picker, count, setCount, builder, workspace, reference, makingVariations, description, generate,
  };
}

/** The description box and the button, or buttons, under it. */
export function TextDesignCard({
  design,
  sent = design.description,
  runLabel,
  redoLabel,
  onRun,
  aside,
  onIssueCount,
}: {
  design: ReturnType<typeof useTextDesign>;
  /** The words the run will send, where the page adds some of its own — what the ideas go by. */
  sent?: string;
  /** The button's words, for one image or several. */
  runLabel: (count: number) => string;
  /** The same with a reference photo and nothing described: there is only the photo to work from. */
  redoLabel: (count: number) => string;
  onRun: (variations: boolean) => void;
  aside?: ReactNode;
  onIssueCount?: (count: number) => void;
}) {
  const { prompt, setPrompt, picker, count, setCount, builder, reference, description } = design;

  return (
    <div className="space-y-1">
      <PromptCard
        label="Description"
        value={prompt}
        onChange={setPrompt}
        rows={4}
        // Phrased without a direction: the builder is to the left on a
        // desktop and above on a phone.
        placeholder="Tap for ideas, type freely, or pick options in the Jewellery Builder…"
        ideas={descriptionIdeas(sent, Boolean(reference.photo))}
        // A pasted photo is the reference photo, not text — same as
        // "Start from a photo", just without leaving the keyboard.
        onPasteImage={reference.pick}
        onIssueCount={onIssueCount}
        topSlot={builder.selectedCount > 0 ? <JewelrySelectionChips builder={builder} /> : undefined}
        aside={aside}
        footerStart={<ImageCountSelector count={count} onChange={setCount} options={TEXT_COUNT_OPTIONS} />}
        footerEnd={<InlineModelSelect {...picker} />}
      />

      {reference.photo ? (
        // With a reference: change this design, or design new options from it.
        <div className="flex gap-2">
          <RunButton onClick={() => onRun(false)} icon={<Wand2 size={14} />} className="flex-1">
            {description ? runLabel(count) : redoLabel(count)}
          </RunButton>
          <RunButton
            onClick={() => onRun(true)}
            icon={<Sparkles size={14} />}
            className="flex-1 bg-transparent hover:bg-gold/10"
          >
            {count > 1 ? `Make ${count} variations` : "Make a variation"}
          </RunButton>
        </div>
      ) : (
        <RunButton
          onClick={() => onRun(false)}
          // Nothing to work from yet: the builder starts empty.
          disabled={!description}
          icon={<Wand2 size={14} />}
        >
          {runLabel(count)}
        </RunButton>
      )}
    </div>
  );
}
