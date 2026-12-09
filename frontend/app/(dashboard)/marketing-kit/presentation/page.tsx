"use client";

import { OpeningRun } from "@/components/studio/ToolChrome";
import { Suspense } from "react";
import { PresentationWorkspace } from "@/components/studio/PresentationWorkspace";

/**
 * Presentation: drop in anything — Excel, an old PowerPoint, PDFs, Word,
 * photos — and get a designed deck back, then refine it by chat. See
 * PresentationWorkspace.
 */
export default function PresentationPage() {
  return (
    <Suspense fallback={<OpeningRun label="Opening…" hint="" />}>
      <PresentationWorkspace />
    </Suspense>
  );
}
