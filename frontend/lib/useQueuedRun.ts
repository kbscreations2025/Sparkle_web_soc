"use client";

import { useState } from "react";
import type { ApiResult, QueuedJob, QueuedResult } from "./api";
import { useCreditGuard } from "./credit-guard";
import { useJobs } from "./jobs-context";
import { useSettledJob } from "./useSettledJob";

export type RunStatus = "idle" | "running" | "done" | "failed";

/**
 * One run followed from the click to its result, for a page with no refine
 * loop: Image to Text, Image to Video, Brand Story and the catalogs. The
 * generate-then-refine tools get the same from `useGenerationWorkspace`.
 *
 * The page keeps its own `status` and `error`, since reopening a past run sets
 * them too. `onSettled` must only set state — see `useSettledJob`.
 */
export function useQueuedRun({
  setStatus,
  setError,
  onSettled,
}: {
  setStatus: (status: RunStatus) => void;
  setError: (message: string) => void;
  onSettled: (job: QueuedJob) => void;
}) {
  const { jobs, track } = useJobs();
  const creditGuard = useCreditGuard();
  /**
   * The run this page is following. State rather than a ref because the
   * progress bar renders from it — a ref write would not re-render, so the
   * bar would lag a tick behind the job it is measuring.
   */
  const [jobId, setJobId] = useState<string | null>(null);
  const job = jobId ? (jobs.find((entry) => entry.id === jobId) ?? null) : null;

  useSettledJob(job, (settled) => {
    setJobId(null);
    onSettled(settled);
  });

  return {
    job,
    /** Makes the page's own request and follows what it queued. */
    start: async (send: () => Promise<ApiResult<QueuedResult>>, failMessage: string) => {
      setError("");
      setStatus("running");

      const res = await send();
      if (res.status === "queued" && res.job) {
        setJobId(res.job.id);
        track(res.job);
      } else if (creditGuard(res)) {
        setStatus("idle");
      } else {
        setStatus("failed");
        setError(res.message || failMessage);
      }
    },
    /** Back to an empty page. A run still going carries on in the queue. */
    reset: () => {
      setStatus("idle");
      setError("");
      setJobId(null);
    },
  };
}
