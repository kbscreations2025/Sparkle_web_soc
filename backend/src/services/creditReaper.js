const Job = require("../models/job");
const credit = require("./credits");
const { getQueueForType } = require("../queue");

/**
 * Closes out runs left unfinished. Runs at worker startup and every half hour
 * after (see startWorker), so credits a dead run left frozen come back within
 * hours rather than at the next deploy.
 *
 * Every normal path closes its own hold: a run that succeeds settles, a run
 * that fails for good refunds. A worker killed mid-generation does neither,
 * and leaves a job `running` with its credits frozen. When the worker comes
 * back, those runs are ended rather than resumed:
 *
 *   - A job still `running` that BullMQ has given up on (failed, typically
 *     for stalling too often) was interrupted. It is marked failed and its
 *     hold refunded. One BullMQ still has active, waiting or delayed is left
 *     alone — see `abandonedByOwnQueue`.
 *
 *   - A job already finished, failed or cancelled with its hold still open
 *     (a settle or refund that threw) is refunded.
 *
 * Always a refund, never a charge — even for a job marked completed: the user
 * has their images, there is no reliable count to bill, and the refund is in
 * the ledger where it can be found and corrected.
 *
 * A `queued` job is left alone until it is a day old, far past any real wait.
 * One this worker's queue isn't holding by then was lost with some Redis (a
 * developer's, say) and will never run, so it is closed and refunded too.
 *
 * ONLY ITS OWN JOBS. Production and every developer's machine each have their
 * own Redis, but they can share one MongoDB. A local `npm run dev` restart
 * used to end every `running` job in that database — production's live runs
 * included, on every backend file save (29 colleagues' runs on 2026-11-06).
 * So a running job is closed only when this worker's own queue has failed it
 * (BullMQ's job id is the Mongo id), or when it has been running far longer
 * than any run can take — an orphan, whoever owned it.
 */
const INTERRUPTED_MESSAGE = "Interrupted — the server restarted during this run. Your credits were returned.";

const NEVER_STARTED_MESSAGE = "This run never started. Your credits were returned.";

/** No run lasts this long; a job "running" past it has no worker left, whoever owned it. */
const ORPHANED_AFTER_MS = 2 * 60 * 60 * 1000;

/** No queue backs up this long; a job still "queued" past it was lost. */
const QUEUED_ORPHANED_AFTER_MS = 24 * 60 * 60 * 1000;

/** A hold closed this recently may still be settling on the deployment that ran it. */
const SETTLING_GRACE_MS = 10 * 60 * 1000;

/**
 * Whether this worker's own queue has given up on the job.
 *
 * Being in the queue is not enough. During a deploy the old instance is still
 * finishing its runs on the same queue when the new one starts, and closing
 * those here — refund now, settle there seconds later — released 77 holds
 * twice (2026-10-12 → 2026-12-09). A run whose worker really died is handed
 * back by BullMQ once its lock lapses, and the rerun settles once.
 *
 * `missing` is the answer for a job this queue doesn't have at all. Unsure
 * (Redis unreachable) counts as no: leaving a run alone is recoverable,
 * killing someone's is not.
 */
async function abandonedByOwnQueue(job, { missing = false } = {}) {
  try {
    const queued = await getQueueForType(job.type).getJob(String(job._id));
    if (!queued) return missing;
    return (await queued.getState()) === "failed";
  } catch {
    return false;
  }
}

async function closeInterruptedJobs() {
  const jobs = await Job.find({
    $or: [
      { status: "running" },
      { status: "queued", createdAt: { $lt: new Date(Date.now() - QUEUED_ORPHANED_AFTER_MS) } },
      { status: { $in: ["failed", "cancelled", "completed"] }, "credits.held": { $gt: 0 }, "credits.settled": false },
    ],
  }).exec();

  let closed = 0;
  let skipped = 0;
  const now = Date.now();

  for (const job of jobs) {
    try {
      const interrupted = job.status === "running";
      const lost = job.status === "queued";

      if (interrupted) {
        const started = (job.startedAt || job.createdAt)?.getTime?.() ?? now;
        const orphaned = now - started > ORPHANED_AFTER_MS;
        if (!orphaned && !(await abandonedByOwnQueue(job))) {
          skipped += 1;
          continue;
        }
      } else if (lost) {
        // Only fetched once a day old: if no queue of ours still has it, it never runs.
        if (!(await abandonedByOwnQueue(job, { missing: true }))) {
          skipped += 1;
          continue;
        }
      } else if (job.updatedAt && now - job.updatedAt.getTime() < SETTLING_GRACE_MS) {
        skipped += 1;
        continue;
      }

      const holdOpen = job.credits?.held > 0 && !job.credits.settled;

      if (holdOpen) {
        await credit.refundRun({
          credits: { ...job.credits.toObject(), tenantId: job.tenantId, userId: job.userId, tool: job.tool },
          jobId: job._id,
          reason: interrupted
            ? "interrupted — worker restarted"
            : lost
              ? "never started — lost from the queue"
              : `closed by cleanup — ${job.status} job with an open hold`,
        });
        job.credits.settled = true;
      }

      if (interrupted || lost) {
        job.status = "failed";
        job.error = lost
          ? { message: NEVER_STARTED_MESSAGE, code: "lost" }
          : { message: INTERRUPTED_MESSAGE, code: "interrupted" };
        job.finishedAt = new Date();
      }

      await job.save();
      closed += 1;
    } catch (err) {
      console.error(`[credits] could not close job ${job._id}:`, err.message);
    }
  }

  if (closed > 0) console.log(`[credits] closed ${closed} unfinished job(s)`);
  if (skipped > 0) console.log(`[credits] left ${skipped} job(s) another worker may still be running`);
  return closed;
}

module.exports = { closeInterruptedJobs };
