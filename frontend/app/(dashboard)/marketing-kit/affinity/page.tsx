"use client";

import { OpeningRun } from "@/components/studio/ToolChrome";
import { Suspense } from "react";
import { AffinityWorkspace } from "@/components/studio/AffinityWorkspace";

/** Several pieces turned into a catalog deck — see AffinityWorkspace. */
export default function AffinityPage() {
  return (
    <Suspense fallback={<OpeningRun label="Opening…" hint="" />}>
      <AffinityWorkspace kind="affinity" />
    </Suspense>
  );
}
