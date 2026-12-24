const { enqueueJob, toPublicJob } = require("../queue");
const { parseDataUri, isOwnConversation } = require("../generationService");
const { logRequestAudit } = require("../auditLog");
const credit = require("../services/credits");
const { loadTenantOrThrow } = require("../aiRouting");
const { resolveIntent, intentForTool, refineCountFor, describeIntent } = require("../prompts/intent");
const { lookAfter } = require("../prompts/chatToEdit");

/**
 * The half of an image-generating route that never varies: hand the work to
 * the queue, record that it was asked for, and answer with the job.
 *
 * What each tool does for itself is validation and shaping its payload —
 * everything after that is the same for all of them, so it lives here rather
 * than once per route.
 */

/**
 * Ceiling for the queue thumbnail stored on the job. A 96px JPEG lands around
 * 3–6KB; 32KB leaves room for an odd encoder without letting a client store a
 * real image in a field returned with every job listing. Oversized previews
 * are dropped, not rejected — a missing thumbnail is a cosmetic loss and no
 * reason to refuse the generation itself.
 */
const MAX_PREVIEW_BYTES = 32 * 1024;

function safePreview(preview) {
  if (typeof preview !== "string" || !preview.startsWith("data:image/")) return null;
  return Buffer.byteLength(preview, "utf8") <= MAX_PREVIEW_BYTES ? preview : null;
}

/** Parses a list of data URIs, dropping any that aren't one. */
function parseImages(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.map(parseDataUri).filter(Boolean);
}

/**
 * The follow-up half of a request — the same shape every refine-capable tool
 * sends — as its worker takes it, given the already-parsed image to edit.
 */
function refinementPayload(body, refineImage) {
  return {
    isRefinement: true,
    refineImage,
    references: parseImages(body.referenceImages),
    instruction: body.instruction,
    // The picture to edit carries the person's marks: see prompts/request.js.
    annotated: Boolean(body.annotated),
    displayPrompt: body.displayPrompt,
    requestedModel: body.model,
    requestedQuality: body.quality,
    conversationId: body.conversationId,
    parentGenerationId: body.parentGenerationId,
  };
}

/**
 * Pulls that half out of a body. Null when the body isn't a follow-up or its
 * image doesn't parse — the sketch tools then treat it as a first run.
 */
function readRefinement(body) {
  if (!body.refineImage || !body.instruction) return null;
  const [parsed] = parseImages(body.refineImage);
  return parsed ? refinementPayload(body, parsed) : null;
}

/**
 * Reads what a follow-up asks for and records it on the run: the intent rides
 * in the payload for the worker's prompt, the image count decides the price,
 * and the label is what the chat shows. A failure here is never a reason to
 * refuse the follow-up — it just runs as a plain edit, as before.
 */
async function withRefineIntent({ dbUser, tool, request, payload }) {
  try {
    const tenant = await loadTenantOrThrow(dbUser).catch(() => null);
    const intent = intentForTool(await resolveIntent(payload.instruction, { tenant }), tool);
    const count = refineCountFor(intent, tool);
    const intentLabel = describeIntent(intent, tool, count);
    return {
      request: { ...request, count, intentLabel },
      payload: { ...payload, intent, count, intentLabel },
    };
  } catch (err) {
    console.warn(`${tool}: could not read the follow-up's intent — running it as a plain edit:`, err.message);
    return { request, payload };
  }
}

/**
 * A skill typed in Chat to Edit ("/sketch in ink") runs through that tool's
 * own route — its prompt, its permission, its price — with the message sent
 * alongside as `chatMessage`. The run is then a turn of that chat: queued,
 * recorded and reopened there (see recordGeneration's `chatTurn`). Null for a
 * run from the tool's own page.
 */
function readChatTurn(body, tool, request) {
  const message = typeof body?.chatMessage === "string" ? body.chatMessage.trim().slice(0, 2000) : "";
  return message ? { message, look: lookAfter(tool, request?.background) } : null;
}

/**
 * @param request A display/audit description of the run. No image bytes.
 * @param payload What the handler actually needs, images included — this goes
 *                to Redis rather than into the job document.
 */
async function queueGeneration(req, res, { type, tool, request, payload, preview, message: baseMessage }) {
  const { dbUser } = req;

  // Before the hold: a turn on someone else's conversation is refused with
  // nothing charged. Reading a colleague's chat is allowed (with
  // org.conversations.read); adding to it never is.
  const conversationId = payload?.conversationId ?? request?.conversationId ?? req.body?.conversationId ?? null;
  if (!(await isOwnConversation(dbUser, conversationId))) {
    return res.status(403).json({
      status: "error",
      message: "This chat belongs to someone else — you can view it but not continue it.",
      code: "forbidden",
    });
  }

  // A follow-up is read before it is priced: "more designs" makes several
  // images and must be held for as several. See prompts/intent.js.
  if (request?.isRefinement && payload?.instruction) {
    ({ request, payload } = await withRefineIntent({ dbUser, tool, request, payload }));
  }
  const message = request?.intentLabel ? `${baseMessage} (${request.intentLabel})` : baseMessage;

  const chatTurn = readChatTurn(req.body, tool, request);
  if (chatTurn) {
    payload = { ...payload, chatTurn };
    // So the queue rail can open the chat while the run is still going.
    request = { ...request, conversationId };
  }

  /*
   * Paid for before it is queued, never after. A job that reaches the queue
   * unpaid can be picked up by a worker within milliseconds, and by then
   * refusing it means killing a run already in flight.
   *
   * `request.modelId ?? request.model` because Image to Video's `model` is a
   * composite key built for the duration estimator — it matches no pricing
   * rule, and reading it here would bill every video at the catch-all rate.
   */
  let credits;
  try {
    const priced = await credit.quote({
      tenantId: dbUser.tenantId,
      tool,
      modelId: request.modelId ?? request.model ?? null,
      quality: request.quality ?? null,
      count: request.count ?? request.imageCount ?? 1,
      durationSeconds: request.durationSeconds,
    });

    if (priced) {
      const jobHint = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const held = await credit.holdForRun({
        tenantId: dbUser.tenantId,
        userId: dbUser._id,
        userName: dbUser.name || dbUser.email,
        tool,
        priced,
        jobHint,
      });
      credits = { ...held, jobHint, tenantId: dbUser.tenantId, userId: dbUser._id, tool };
    }
  } catch (err) {
    if (err.code === "insufficient_credits") {
      // 402, not 403: this is not a permission problem, and the client
      // renders it as "top up" rather than "you can't do this".
      return res.status(402).json({
        status: "error",
        message: `This run costs ${err.required} credits and you have ${err.available}.`,
        code: "insufficient_credits",
        required: err.required,
        available: err.available,
      });
    }
    console.error(`${tool}: could not price the run:`, err.message);
    return res.status(503).json({
      status: "error",
      message: "Credits are unavailable right now. Please try again shortly.",
      code: "credits_unavailable",
    });
  }

  try {
    const job = await enqueueJob({
      tenantId: dbUser.tenantId,
      userId: dbUser._id,
      userName: dbUser.name || dbUser.email,
      type,
      // Where the run is found again. What it cost, above, is the real tool's.
      tool: chatTurn ? "chat_to_edit" : tool,
      preview: safePreview(preview),
      request,
      // The frozen quote rides with the job so the worker can settle it
      // without re-resolving a price that may have changed since.
      payload: credits ? { ...payload, credits } : payload,
      credits,
    });

    // Now that the job exists, tie the hold to it — this is what the
    // settlement and the reaper look it up by.
    if (credits?.held) await credit.attachJob(credits.jobHint, credits.accountId, job._id);

    logRequestAudit(req, {
      tenantId: dbUser.tenantId,
      action: "job.queued",
      status: "success",
      targetType: "job",
      targetId: String(job._id),
      message,
      metadata: {
        tool,
        jobType: type,
        provider: request.provider,
        model: request.model,
        creditsHeld: credits?.held ?? 0,
      },
    });

    // 202: taken, not done. The body carries the job rather than a result.
    res.status(202).json({ status: "queued", job: toPublicJob(job), creditsHeld: credits?.held ?? 0 });
  } catch (err) {
    console.error(`${tool}: could not queue the job:`, err.message);

    /*
     * The queue refused the work after the credits were frozen. Without this
     * the user is charged for a run that does not exist, and nothing else
     * will ever release it: the reaper finds holds by job id, and this hold
     * never got one.
     */
    if (credits?.held) {
      await credit
        .refundRun({ credits, jobId: null, reason: "queue unavailable" })
        .catch((releaseErr) => console.error(`${tool}: could not release the hold:`, releaseErr.message));
    }

    res.status(503).json({
      status: "error",
      message: "The job queue is unavailable right now. Please try again shortly.",
      code: "queue_unavailable",
    });
  }
}

/** Reference photos a text-to-image or text-to-sketch run takes — the pages offer the same. */
const MAX_REFERENCE_PHOTOS = 4;

module.exports = { queueGeneration, parseImages, refinementPayload, readRefinement, readChatTurn, MAX_REFERENCE_PHOTOS };
