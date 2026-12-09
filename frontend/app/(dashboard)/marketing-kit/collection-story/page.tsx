"use client";

import { OpeningRun } from "@/components/studio/ToolChrome";
import { Suspense } from "react";
import { AffinityWorkspace } from "@/components/studio/AffinityWorkspace";

/**
 * Collection Story: the Affinity deck under its own name, with its own saved
 * kits — same pieces, same catalog copy. See AffinityWorkspace.
 */
export default function CollectionStoryPage() {
  return (
    <Suspense fallback={<OpeningRun label="Opening…" hint="" />}>
      <AffinityWorkspace kind="collection_story" />
    </Suspense>
  );
}
