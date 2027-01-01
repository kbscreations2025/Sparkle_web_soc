"use client";

import { useState } from "react";
import { useModelQuality } from "@/lib/useModelQuality";

/** One entry of a tool's model list (`IMAGE_EDIT_MODELS` and the others in lib/api.ts). */
type PickableModel = { id: string; label: string; quality: string; qualities?: readonly string[]; provider?: string };

/**
 * The model and output size a tool runs on, in the shape `InlineModelSelect`
 * takes: a page spreads it into the picker in its form and hands it whole to
 * `GenerationResults`, so both always show the same choice.
 */
export function useModelPicker<T extends PickableModel>(models: readonly T[], initial: T["id"]) {
  const [value, onChange] = useState<T["id"]>(initial);
  const [quality, onQualityChange] = useModelQuality(value);

  return { models, value, onChange, showQuality: true, quality, onQualityChange };
}

export type ModelPicker<TModel extends string = string> = {
  models: readonly (PickableModel & { id: TModel })[];
  value: TModel;
  onChange: (id: TModel) => void;
  quality: string;
  onQualityChange: (quality: string) => void;
};
