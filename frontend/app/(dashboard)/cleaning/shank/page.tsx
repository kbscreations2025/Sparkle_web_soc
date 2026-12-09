"use client";

import { CleaningWorkspace } from "@/components/studio/CleaningWorkspace";
import { OFFERED_TESTING_CLEANING_MODELS, DEFAULT_TESTING_CLEANING_MODEL } from "@/lib/api";

/**
 * Shank Retouch: the studio retouch (white background, polished metal in one
 * set of tones, brilliant natural stones) plus a brief that gives the ring's
 * band special care — see SHANK_CLEANING_PROMPT, backend/src/prompts/shankCleaning.js.
 *
 * It offers the same two models as Cleaning in Testing, the ones that held
 * up against that prompt, so a shank retouch comes back looking like a studio result.
 */
export default function CleaningShankPage() {
  return (
    <CleaningWorkspace
      modelOptions={OFFERED_TESTING_CLEANING_MODELS}
      defaultModel={DEFAULT_TESTING_CLEANING_MODEL}
      promptVariant="shank"
      // One photo at a time, like the other cleaning pages.
      maxImages={1}
    />
  );
}
