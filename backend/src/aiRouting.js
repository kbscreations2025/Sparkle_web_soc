const Tenant = require("./models/tenant");
const { decryptSecret } = require("./secrets");
const gemini = require("./providers/gemini");
const openai = require("./providers/openai");
const openrouter = require("./providers/openrouter");
const { openrouterEquivalentFor } = require("./providers/modelEquivalents");
const { aspectOf } = require("./services/cutout");

/** One entry per provider this router knows how to call — see `candidatesFor`. */
const PROVIDER_MODULES = { gemini, openai, openrouter };
const PROVIDER_LABELS = { gemini: "Gemini", openai: "OpenAI", openrouter: "OpenRouter" };

/** Thrown when a tenant has no usable key for the requested provider. */
class NoProviderError extends Error {
  constructor(message) {
    super(message);
    this.code = "no_provider_configured";
  }
}

/**
 * Every image-generating route needs the tenant behind the request before it
 * can route a model call. Centralized so each route doesn't repeat the same
 * lookup and the same "no tenant" error.
 */
async function loadTenantOrThrow(dbUser) {
  const tenant = await Tenant.findOne({ _id: dbUser.tenantId, deletedAt: null });
  if (!tenant) throw new NoProviderError("This organization could not be found.");
  return tenant;
}

/**
 * Resolves a requested model id to the provider that serves it, its
 * canonical model id, quality tier and display label. OpenAI's model list is
 * checked first: Gemini's `resolveModel` silently falls back to its own
 * default for anything it doesn't recognise, which would otherwise swallow an
 * OpenAI id and run it on Gemini instead of reporting it as OpenAI.
 *
 * `requestedQuality` is what the user picked, and is resolved against the
 * *resolved* model rather than the requested one — the two differ whenever a
 * bad model id falls back, and validating against the id that will not be
 * used would let a size the real model cannot produce through. Omitting it
 * yields that model's best, which is what every caller got before the picker
 * existed.
 */
function resolveProviderModel(requestedModel, requestedQuality) {
  if (openai.isKnownModel(requestedModel)) {
    return {
      provider: "openai",
      model: requestedModel,
      quality: openai.qualityFor(requestedModel, requestedQuality),
      modelLabel: openai.labelFor(requestedModel),
    };
  }
  if (openrouter.isKnownModel(requestedModel)) {
    return {
      provider: "openrouter",
      model: requestedModel,
      quality: openrouter.qualityFor(requestedModel, requestedQuality),
      modelLabel: openrouter.labelFor(requestedModel),
    };
  }
  const model = gemini.resolveModel(requestedModel);
  return {
    provider: "gemini",
    model,
    quality: gemini.qualityFor(model, requestedQuality),
    modelLabel: gemini.labelFor(model),
  };
}

/**
 * The user-facing reading of a failed generation, independent of how it will
 * be delivered. Routes turn this into an HTTP response; the queue worker
 * stores it on the job instead, and both want the same wording for the same
 * failure.
 */
function classifyProviderError(err, provider = "gemini") {
  if (err instanceof NoProviderError) {
    return { message: err.message, code: err.code, noProvider: true };
  }
  // Already in the user's language, and about this application rather than
  // the provider — a content-filter refusal or a video that ran long. Reading
  // it through the provider's classifier would replace a specific,
  // actionable sentence with "something went wrong talking to the model".
  if (err?.expose && err.message) {
    return { message: err.message, code: err.code ? String(err.code) : null, noProvider: false };
  }
  const { message, code } = (PROVIDER_MODULES[provider] || PROVIDER_MODULES.gemini).classifyError(err);
  return { message, code: code === undefined ? null : String(code), noProvider: false };
}

/**
 * Shared failure response for the image-generating routes: a `NoProviderError`
 * is a 503 the tenant needs to act on, anything else is classified (by
 * whichever provider actually ran) and reported as a 502 (the model didn't
 * deliver) or 500 (a bug here).
 */
function sendGenerationError(res, err, routeName, provider = "gemini") {
  if (err instanceof NoProviderError) {
    return res.status(503).json({ status: "error", message: err.message, code: err.code });
  }
  const { message, code } = PROVIDER_MODULES[provider].classifyError(err);
  console.error(`${routeName} route failed:`, err.geminiText || err.openaiText || err.message || err);
  const status = err.geminiText !== undefined || err.openaiText !== undefined || code !== undefined ? 502 : 500;
  res.status(status).json({ status: "error", message, code: "generation_failed" });
}

/**
 * The candidates for one model call: the requested provider's own enabled
 * keys, plus — when the requested model has an OpenRouter equivalent (see
 * `providers/modelEquivalents.js`) — this tenant's enabled OpenRouter keys,
 * merged into one list and sorted by the same `priority` number a super
 * admin already sets. That's what lets an OpenRouter key sit at priority 4
 * behind two Gemini keys and an OpenAI key and actually be tried in that
 * order, rather than only ever competing with other OpenRouter rows.
 *
 * A row belonging to neither the requested provider nor OpenRouter is left
 * out; an OpenRouter row is left out too when the requested model has no
 * known OpenRouter id — trying it would only ever fail, so it's dropped
 * instead of attempted.
 */
function candidatesFor(tenant, provider, modelId) {
  const equivalent = provider === "openrouter" ? modelId : openrouterEquivalentFor(provider, modelId);

  return tenant
    .routableProviders() // every enabled key, already sorted by priority
    .filter((entry) => entry.provider === provider || entry.provider === "openrouter")
    .map((entry) => {
      if (entry.provider === provider) return { entry, mod: PROVIDER_MODULES[provider], modelId };
      if (!equivalent) return null; // an OpenRouter row, but this model has no OpenRouter id
      return { entry, mod: openrouter, modelId: equivalent };
    })
    .filter(Boolean);
}

/**
 * Tries each candidate in order, stopping at the first success. Each key
 * already gets its own transient-error retry inside the provider call (see
 * `withRetry` in providers/shared.js) — this is the layer above that: once a
 * key's own retries are exhausted, move on to the tenant's next one rather
 * than failing the whole request over one bad or rate-limited key.
 *
 * 401/403 count on top of `retryable`: those aren't worth retrying on the
 * *same* key (the key itself is bad), but a different key on the same tenant
 * may not be revoked or rate-limited at all. Each error is read by the module
 * that produced it, since candidates can span modules (a Gemini row and an
 * OpenRouter row are not the same module's problem to classify).
 */
async function tryCandidates(candidates, attempt) {
  let lastErr;
  for (let i = 0; i < candidates.length; i++) {
    try {
      return await attempt(candidates[i]);
    } catch (err) {
      lastErr = err;
      const isLastCandidate = i === candidates.length - 1;
      const { code, retryable } = candidates[i].mod.classifyError(err);
      if (isLastCandidate || !(retryable || code === 401 || code === 403)) throw err;
      console.warn(
        `[aiRouting] candidate ${i + 1}/${candidates.length} (${candidates[i].entry.provider}) failed — trying the next one`
      );
    }
  }
  throw lastErr; // unreachable when candidates is non-empty; keeps the type honest for an empty array
}

/**
 * The part every model call needs, whatever comes out of it: refuse with
 * `missingMessage` when the tenant has no usable key, otherwise try the
 * candidates in turn (see `tryCandidates`) with each one's secret loaded for
 * its attempt, and record on the tenant which keys worked and which failed.
 * Built once so images, text and video share one failover policy — and so
 * another provider is a new candidate, not another copy of this loop.
 *
 * `call({ entry, mod, modelId, apiKey })` makes the request itself.
 *
 * @throws {NoProviderError} if `candidates` is empty.
 * @returns {{ output, providerId, provider, modelId }} — which provider and
 *   model id actually answered, for the history record.
 */
async function runOnCandidates(tenant, candidates, missingMessage, call) {
  if (candidates.length === 0) throw new NoProviderError(missingMessage);

  let used;
  try {
    const output = await tryCandidates(candidates, async (candidate) => {
      const { entry, mod } = candidate;
      // Loaded fresh per attempt: `candidates` came off a query without
      // `+aiProviders.credential`, so the secret has to be fetched by id.
      const withCredential = await Tenant.loadProvider(tenant._id, entry._id);
      const apiKey = decryptSecret(withCredential.credential, { provider: entry.provider });

      try {
        const result = await call({ ...candidate, apiKey });
        tenant.recordProviderSuccess(entry._id);
        used = candidate;
        return result;
      } catch (err) {
        tenant.recordProviderFailure(entry._id, mod.classifyError(err).code);
        throw err;
      }
    });
    return { output, providerId: used.entry._id, provider: used.entry.provider, modelId: used.modelId };
  } finally {
    // Health bookkeeping is best-effort: a write error here is logged and
    // swallowed rather than turned into a failure the user sees, since it
    // changes nothing about whether their output was produced.
    try {
      await tenant.save();
    } catch (err) {
      console.error("could not record provider health:", err.message);
    }
  }
}

function noKeyMessage(provider) {
  return `This organization has no ${PROVIDER_LABELS[provider]} key configured. Ask a super admin to add one.`;
}

/**
 * An image out. `images` is `[{ mimeType, base64 }]`, sent in that order with
 * the prompt last — see `generateImage` in each provider module.
 *
 * `keepShape` is for a follow-up: the result takes the shape of the picture it
 * edits. Left unsaid, a 4:5 result came back square from its first follow-up.
 */
async function routeProviderCall({ tenant, provider, modelId, prompt, images, quality, aspectRatio, keepShape = false }) {
  const ownShape = keepShape && !aspectRatio ? await aspectOf(images[0]) : null;
  return runOnCandidates(tenant, candidatesFor(tenant, provider, modelId), noKeyMessage(provider), ({ mod, apiKey, modelId: resolvedModelId }) =>
    mod.generateImage({
      apiKey,
      modelId: resolvedModelId,
      prompt,
      images,
      quality: mod.qualityFor(resolvedModelId, quality),
      // The photo editors take fewer shapes, and pick the photo's nearest among them on their own.
      aspectRatio: aspectRatio || (mod.keepsShape?.(resolvedModelId) ? null : ownShape),
    })
  );
}

/**
 * Text out — Image to Text, the writing halves of Marketing Kit, and the
 * analysis steps of Sketch to Image, Image to Video and the follow-up reader.
 *
 * Same candidate list as images (see `candidatesFor`): the tenant's Gemini
 * keys and — since the text models have OpenRouter equivalents — its
 * OpenRouter keys, interleaved by the priority a super admin sets.
 * OpenRouter's `generateText` takes the same arguments and returns the same
 * shape as Gemini's, so callers don't change.
 *
 * `output` is `{ text, finishReason, blocked, truncated }` rather than image
 * bytes — see `gemini.generateText`.
 *
 * `provider: "openrouter"` with an OpenRouter id calls a model that only
 * OpenRouter serves, on the tenant's OpenRouter keys alone — the studio 360°'s
 * reader (TURNTABLE.readerModel), which runs where Wan and Nano Banana do.
 */
async function routeTextCall({ tenant, provider = "gemini", modelId, prompt, images, parts, ...options }) {
  return runOnCandidates(
    tenant,
    candidatesFor(tenant, provider, modelId),
    provider === "openrouter"
      ? noKeyMessage("openrouter")
      : "This organization has no Gemini or OpenRouter key configured. Ask a super admin to add one.",
    ({ mod, apiKey, modelId: resolvedModelId }) => mod.generateText({ apiKey, modelId: resolvedModelId, prompt, images, parts, ...options })
  );
}

/**
 * A video out, across providers in the tenant's key priority order — same
 * candidate list as images (see `candidatesFor`): a Veo model tries the
 * Gemini keys and, when it has an OpenRouter equivalent, the OpenRouter keys,
 * interleaved by priority. An OpenRouter-only model (Kling, Wan…) uses only
 * OpenRouter keys. Failover matters more here than anywhere: a run is
 * minutes long, so a rate-limited key should cost a retry on the next key
 * rather than the whole job.
 *
 * The two providers take differently shaped inputs: Gemini gets its SDK
 * `image`/`config`, OpenRouter gets the raw `views` and plain settings.
 */
async function routeVideoCall({ tenant, provider = "gemini", modelId, prompt, image, config, views, frames, generateAudio, onPoll }) {
  return runOnCandidates(tenant, candidatesFor(tenant, provider, modelId), noKeyMessage(provider), ({ entry, mod, apiKey, modelId: resolvedModelId }) =>
    entry.provider === "openrouter"
      ? mod.generateVideo({
          apiKey,
          modelId: resolvedModelId,
          prompt,
          views,
          // Both ends pinned, and silence — the turntable's quarter-turns
          // (see video/turntable.js). OpenRouter only.
          frames,
          generateAudio,
          aspectRatio: config.aspectRatio,
          resolution: config.resolution,
          durationSeconds: config.durationSeconds,
          onPoll,
        })
      : mod.generateVideo({ apiKey, modelId: resolvedModelId, prompt, image, config, onPoll })
  );
}

module.exports = {
  routeProviderCall,
  routeTextCall,
  routeVideoCall,
  resolveProviderModel,
  loadTenantOrThrow,
  sendGenerationError,
  classifyProviderError,
};
