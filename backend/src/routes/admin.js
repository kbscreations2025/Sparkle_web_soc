const express = require("express");
const mongoose = require("mongoose");
const loginApi = require("../loginApi");
const { requireAuth, requireSuperAdmin } = require("../middleware/auth");
const { liveSessionCounts, forceLogout, emitToUser } = require("../socket");
const { GRANT_GROUPS, DEFAULT_MEMBER_GRANTS, unknownGrants } = require("../grants");
const { logRequestAudit } = require("../auditLog");
const { handle, bad, notFound, isId, toMember, validateScope } = require("./_shared");
const Tenant = require("../models/tenant");
const User = require("../models/user");
const credit = require("../services/credits");
const { moveMember, MoveRefused } = require("../services/moveMember");
const mailer = require("../services/mailer");
const push = require("../services/push");
const { cleanUpdateHtml } = require("../services/updateHtml");
const Notification = require("../models/notification");
const { parseDataUri } = require("../generationService");
const { uploadLibraryImage } = require("../storage/libraryImage");

/** Credits a day every newly added member is topped up to, from their organization's pool. */
const DEFAULT_DAILY_ALLOWANCE = 2500;
const { SCOPE_KINDS } = User;

const router = express.Router();

// Every route here is super-admin only. Applied once at the top so no route
// added later can accidentally be left open.
router.use(requireAuth, requireSuperAdmin);


/**
 * Loads the organization named in the path and hangs it on `req.tenant`, for
 * every route nested under it — so no handler below repeats the id check, the
 * lookup and the 404. Handlers mutate `req.tenant` and save it rather than
 * issuing a second query of their own.
 */
router.use(
  "/organizations/:id",
  handle(async (req, res, next) => {
    const { id } = req.params;
    if (!isId(id)) return bad(res, "invalid organization id");

    req.tenant = await Tenant.findOne({ _id: id, deletedAt: null });
    if (!req.tenant) return notFound(res, "organization");
    next();
  })
);

/** True for a zone the runtime knows, e.g. "Asia/Kolkata". */
function isValidTimezone(zone) {
  if (typeof zone !== "string" || !zone.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Shapes an organization for the console — never leaks provider credentials. */
const toOrg = (tenant, { memberCount = 0, adminCount = 0, credits = null, given = 0 } = {}) => ({
  id: tenant._id,
  name: tenant.name,
  slug: tenant.slug,
  status: tenant.status,
  /** Decides when a new day starts for daily credit allowances. */
  timezone: tenant.timezone || "Asia/Kolkata",
  aiProviderCount: tenant.aiProviders?.length ?? 0,
  // The table shows both: total people, and how many carry the admin label.
  memberCount,
  adminCount,
  /**
   * Everything the organization holds — its pool plus every member's own
   * balance — with the frozen portion alongside it.
   *
   * One number would be misleading: an organization showing 200 when 800 is
   * committed to runs already in flight looks broke when it isn't, and the
   * difference is exactly what an admin is trying to judge before granting
   * more.
   */
  credits: { ...(credits ?? { balance: 0, reserved: 0, available: 0, pool: 0, poolAvailable: 0 }), given: given ?? 0 },
  createdAt: tenant.createdAt,
});


/** Counts members and admins per tenant in one pass, rather than a query each. */
async function countsByTenant() {
  const rows = await User.aggregate([
    { $match: { deletedAt: null } },
    {
      $group: {
        _id: "$tenantId",
        memberCount: { $sum: 1 },
        adminCount: { $sum: { $cond: [{ $eq: ["$role", "admin"] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), row]));
}

// ── catalogue ────────────────────────────────────────────────────────────────
// The console renders whatever this returns, so the grant list has exactly one
// definition and the UI can never offer a permission the backend rejects.
router.get(
  "/grants",
  handle(async (req, res) => {
    res.json({
      status: "success",
      groups: GRANT_GROUPS,
      scopeKinds: SCOPE_KINDS,
      // Served rather than duplicated in the console, so adding a provider
      // here is enough to make it selectable there.
      providers: Tenant.PROVIDERS,
    });
  })
);

// ── app users ───────────────────────────────────────────────────────────────
/**
 * Everyone the central login has registered against this application,
 * fetched with the service's own client id/secret rather than a caller's
 * bearer token — so it is never gated on that admin's own central role, and
 * always reflects the full list central holds for this app.
 *
 * This is both the read-only directory the console shows, and the only pool a
 * super admin can pick from when adding someone to an organization — each
 * entry is annotated with where (if anywhere) we already know them, so the
 * console can show who is still unassigned. There is deliberately no route to
 * create a user here; people are provisioned in the central login itself.
 */
router.get(
  "/app-users",
  handle(async (req, res) => {
    let centralUsers;
    try {
      centralUsers = await loginApi.listAppUsersByClient();
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.detail;
      console.warn(`app users unavailable [${status}]: ${detail}`);
      return res.status(502).json({
        status: "error",
        message: detail || "could not reach the central login",
        code: "central_unavailable",
      });
    }

    // Match on both keys: authUserId once someone has signed in, email before that.
    const known = await User.find({ deletedAt: null })
      .select("authUserId email tenantId role status")
      .populate("tenantId", "name slug")
      .lean();

    const byAuthId = new Map(known.filter((row) => row.authUserId).map((row) => [row.authUserId, row]));
    const byEmail = new Map(known.map((row) => [row.email, row]));

    const users = (Array.isArray(centralUsers) ? centralUsers : []).map((person) => {
      const match = byAuthId.get(person.user_id) || byEmail.get(String(person.email).toLowerCase());
      return {
        user_id: person.user_id,
        name: person.name,
        email: person.email,
        status: person.status,
        // Central's own role label. Shown for reference only — it grants nothing here.
        role: person.role,
        grantedAt: person.granted_at,
        organization: match?.tenantId
          ? { id: match.tenantId._id, name: match.tenantId.name, slug: match.tenantId.slug }
          : null,
        memberId: match?._id ?? null,
      };
    });

    res.json({ status: "success", users });
  })
);

// ── organizations ───────────────────────────────────────────────────────────
router.get(
  "/organizations",
  handle(async (req, res) => {
    const [tenants, counts, credits, given] = await Promise.all([
      Tenant.find({ deletedAt: null }).sort({ name: 1 }),
      countsByTenant(),
      credit.totalsByTenant(),
      credit.givenByTenant(),
    ]);

    res.json({
      status: "success",
      organizations: tenants.map((tenant) =>
        toOrg(tenant, {
          ...counts.get(String(tenant._id)),
          credits: credits.get(String(tenant._id)) ?? null,
          given: given.get(String(tenant._id)) ?? 0,
        })
      ),
    });
  })
);

router.post(
  "/organizations",
  handle(async (req, res) => {
    const { name, slug } = req.body || {};
    if (!name?.trim()) return bad(res, "name is required");

    // Derived from the name when not given, since the slug is immutable and
    // most admins shouldn't have to think about it.
    const derived = (slug || name)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!derived) return bad(res, "could not build a URL-safe slug from that name");

    const tenant = await Tenant.create({ name: name.trim(), slug: derived });

    logRequestAudit(req, {
      tenantId: tenant._id,
      action: "org.created",
      status: "success",
      targetType: "tenant",
      targetId: String(tenant._id),
      message: `created organization "${tenant.name}"`,
      metadata: { name: tenant.name, slug: tenant.slug },
    });

    res.status(201).json({ status: "success", organization: toOrg(tenant) });
  })
);

router.patch(
  "/organizations/:id",
  handle(async (req, res) => {
    const { tenant } = req;
    const { name, status, timezone } = req.body || {};

    if (status && !Tenant.TENANT_STATUSES.includes(status)) {
      return bad(res, `status must be one of: ${Tenant.TENANT_STATUSES.join(", ")}`);
    }
    // A real IANA zone only: an unknown one would silently fall back to
    // India time and move every daily-allowance reset without saying so.
    if (timezone !== undefined && !isValidTimezone(timezone)) {
      return bad(res, "timezone must be an IANA zone such as Asia/Kolkata");
    }
    if (!name?.trim() && !status && timezone === undefined) return bad(res, "nothing to update");

    const before = { name: tenant.name, status: tenant.status, timezone: tenant.timezone };

    // Note: `slug` is immutable in the schema, so it is deliberately not
    // updatable here — it is baked into URLs.
    if (name?.trim()) tenant.name = name.trim();
    if (status) tenant.status = status;
    if (timezone !== undefined) tenant.timezone = timezone;
    await tenant.save();

    logRequestAudit(req, {
      tenantId: tenant._id,
      action: "org.updated",
      status: "success",
      targetType: "tenant",
      targetId: String(tenant._id),
      message: `updated organization "${tenant.name}"`,
      metadata: { before, after: { name: tenant.name, status: tenant.status, timezone: tenant.timezone } },
    });

    const counts = await countsByTenant();
    res.json({ status: "success", organization: toOrg(tenant, counts.get(String(tenant._id))) });
  })
);

/**
 * Soft delete — sets deletedAt rather than dropping the document, so an
 * accidental removal is recoverable and past work keeps its owner.
 *
 * The members go with it: linkOnLogin() only filters on a member's own
 * deletedAt, so leaving them behind would let someone keep signing in to an
 * organization that no longer exists.
 */
router.delete(
  "/organizations/:id",
  handle(async (req, res) => {
    const { tenant } = req;
    const now = new Date();

    tenant.deletedAt = now;
    tenant.status = "archived";
    await tenant.save();

    const { modifiedCount } = await User.updateMany(
      { tenantId: tenant._id, deletedAt: null },
      { $set: { deletedAt: now, status: "removed" } }
    );

    logRequestAudit(req, {
      tenantId: tenant._id,
      action: "org.deleted",
      status: "success",
      targetType: "tenant",
      targetId: String(tenant._id),
      message: `deleted organization "${tenant.name}" (${modifiedCount} member(s) removed)`,
      metadata: { removedMembers: modifiedCount },
    });

    res.json({ status: "success", removedMembers: modifiedCount });
  })
);

// ── members ─────────────────────────────────────────────────────────────────
/** Drops a member's live sockets, if they have ever signed in, and records why. */
function forceLogoutMember(req, member, why, metadata) {
  if (!member.authUserId) return;
  forceLogout(member.authUserId);
  logRequestAudit(req, {
    tenantId: member.tenantId,
    action: "auth.force_logout_by_admin",
    status: "success",
    targetType: "user",
    targetId: String(member._id),
    message: `force-logged-out ${member.email} (${why})`,
    metadata,
  });
}

router.get(
  "/organizations/:id/members",
  handle(async (req, res) => {
    const { tenant } = req;

    /*
     * All three key off the tenant the middleware already loaded, so none
     * waits on another — and the totals are narrowed to this organization
     * rather than grouping every account on the platform to read one row.
     */
    const [members, balances, orgCredits, orgGiven] = await Promise.all([
      User.find({ tenantId: tenant._id, deletedAt: null }).sort({ role: 1, email: 1 }),
      credit.balancesByUser(tenant._id),
      credit.totalsByTenant(tenant._id),
      credit.givenByTenant(tenant._id),
    ]);

    // Admins first, then everyone else — matching how the console lists them.
    const live = liveSessionCounts(members.map((m) => m.authUserId));
    const adminCount = members.filter((m) => m.role === "admin").length;

    res.json({
      status: "success",
      organization: toOrg(tenant, {
        memberCount: members.length,
        adminCount,
        credits: orgCredits.get(String(tenant._id)) ?? null,
        given: orgGiven.get(String(tenant._id)) ?? 0,
      }),
      members: members.map((m) => toMember(m, live[m.authUserId] ?? 0, balances.get(String(m._id)) ?? null)),
    });
  })
);


router.post(
  "/organizations/:id/members",
  handle(async (req, res) => {
    // No `permissions` in the body (the console's "add" sends none) means the
    // default tool set; an explicit list — even an empty one — is used as given.
    const { email, name, role, authUserId, permissions = DEFAULT_MEMBER_GRANTS, dataScope } = req.body || {};
    if (!email?.trim()) return bad(res, "email is required");

    const unknown = unknownGrants(permissions);
    if (unknown.length) return bad(res, `unknown permission(s): ${unknown.join(", ")}`);

    const scope = await validateScope(dataScope, req.tenant._id);
    if (scope.error) return bad(res, scope.error);

    // Picked from the central list, so we already know the id central assigned
    // them and can link now. Typed in by hand it stays null, and linkOnLogin()
    // stamps it from their email on first sign-in.
    const member = new User({
      tenantId: req.tenant._id,
      email: email.trim().toLowerCase(),
      ...(authUserId && { authUserId }),
      ...(name?.trim() && { name: name.trim() }),
      // Defaults to "user", the least-privileged label. It is display-only;
      // `permissions` is what actually decides access.
      role: role || "user",
      status: "invited",
    });

    // The baseline grants, the scope-derived ones and the role's limits are
    // all applied by the User model's normalizePermissions hook on save.
    member.applyGrants({
      permissions,
      dataScope: scope.value ?? { kind: "own" },
      grantedByUserId: req.dbUser?._id,
    });
    await member.save();

    // Every new member starts on a daily allowance, topped up from the
    // organization's pool each day. Best-effort: an allowance that can't be
    // set (an empty pool, a credits outage) must not undo adding the person —
    // an admin can set it from the Credits column afterwards.
    try {
      await credit.setDailyAllowance({
        tenantId: req.tenant._id,
        userId: member._id,
        amount: DEFAULT_DAILY_ALLOWANCE,
        actorUserId: req.dbUser?._id,
      });
    } catch (err) {
      console.error(`admin: could not set ${member.email}'s daily allowance:`, err.message);
    }

    logRequestAudit(req, {
      tenantId: req.tenant._id,
      action: "member.added",
      status: "success",
      targetType: "user",
      targetId: String(member._id),
      message: `added member ${member.email}`,
      metadata: { email: member.email, role: member.role, permissions: member.permissions, dataScope: member.dataScope },
    });

    res.status(201).json({ status: "success", member: toMember(member) });
  })
);

router.patch(
  "/members/:id",
  handle(async (req, res) => {
    const { id } = req.params;
    if (!isId(id)) return bad(res, "invalid member id");

    const member = await User.findOne({ _id: id, deletedAt: null });
    if (!member) return notFound(res, "member");

    const { name, role, status, permissions, dataScope } = req.body || {};

    if (permissions !== undefined) {
      if (!Array.isArray(permissions)) return bad(res, "permissions must be an array");
      const unknown = unknownGrants(permissions);
      if (unknown.length) return bad(res, `unknown permission(s): ${unknown.join(", ")}`);
    }
    if (status !== undefined && !User.USER_STATUSES.includes(status)) {
      return bad(res, `status must be one of: ${User.USER_STATUSES.join(", ")}`);
    }

    const scope = await validateScope(dataScope, member.tenantId);
    if (scope.error) return bad(res, scope.error);

    const before = {
      name: member.name,
      role: member.role,
      status: member.status,
      permissions: [...member.permissions],
      dataScope: member.dataScope,
      permissionVersion: member.permissionVersion,
    };

    if (name !== undefined) member.name = name.trim();
    if (role !== undefined) member.role = role;
    if (status !== undefined) member.status = status;

    /*
     * Routed through applyGrants so permissionVersion always moves with the
     * grants and the dataScope keeps its "who granted this" trail.
     *
     * The derived grants are not computed here: the model's
     * normalizePermissions hook adds the baseline, syncs
     * `result.read.others` to the scope, and strips organization-wide grants
     * from a "user" — on every save, so a role change alone is enough.
     */
    if (permissions !== undefined || scope.value) {
      member.applyGrants({
        ...(permissions !== undefined && { permissions }),
        ...(scope.value && { dataScope: scope.value }),
        grantedByUserId: req.dbUser?._id,
      });
    }

    await member.save();

    logRequestAudit(req, {
      tenantId: member.tenantId,
      action: "member.updated",
      status: "success",
      targetType: "user",
      targetId: String(member._id),
      message: `updated member ${member.email}`,
      metadata: {
        before,
        after: {
          name: member.name,
          role: member.role,
          status: member.status,
          permissions: member.permissions,
          dataScope: member.dataScope,
          permissionVersion: member.permissionVersion,
        },
      },
    });

    // Suspending someone has to reach their open tabs. The socket sweep only
    // checks the central login, which still considers them signed in, so
    // without this they would keep a working page until they reloaded.
    if (status !== undefined && status !== "active") {
      forceLogoutMember(req, member, `status changed to "${status}"`, { reason: "status_changed", newStatus: status });
    }

    res.json({ status: "success", member: toMember(member) });
  })
);

/**
 * Soft delete, and status "removed" alongside it so any cached session that
 * still holds this row is refused by resolveAppUser on its next request.
 */
/** Moves a person and their work to another organization. A preview, unless `dryRun` is exactly false. */
router.post(
  "/members/:id/move",
  handle(async (req, res) => {
    const { id } = req.params;
    const { organizationId, dryRun } = req.body || {};
    if (!isId(id) || !isId(organizationId)) return bad(res, "invalid member or organization id");

    let result;
    try {
      const actor = { userId: req.dbUser?._id, name: req.appUser?.name };
      result = await moveMember({ memberId: id, organizationId, actor, dryRun: dryRun !== false });
    } catch (err) {
      if (err instanceof MoveRefused) return bad(res, err.message);
      throw err;
    }

    const { member, from, ...summary } = result;
    if (member) {
      // Both organizations' logs say who moved and where.
      for (const tenantId of [from, member.tenantId]) {
        logRequestAudit(req, {
          tenantId,
          action: "member.updated",
          status: "success",
          targetType: "user",
          targetId: String(member._id),
          message: `moved ${member.email} to ${summary.to}`,
          metadata: { from: String(from), to: String(member.tenantId), ...summary },
        });
      }
      // Their open pages still belong to the old organization.
      forceLogoutMember(req, member, "moved to another organization", { reason: "member_removed" });
    }

    res.json({ status: "success", summary });
  })
);

router.delete(
  "/members/:id",
  handle(async (req, res) => {
    const { id } = req.params;
    if (!isId(id)) return bad(res, "invalid member id");

    const member = await User.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date(), status: "removed" } },
      { new: true }
    );
    if (!member) return notFound(res, "member");

    logRequestAudit(req, {
      tenantId: member.tenantId,
      action: "member.removed",
      status: "success",
      targetType: "user",
      targetId: String(member._id),
      message: `removed member ${member.email}`,
      metadata: { email: member.email },
    });

    // Drop their live sockets now rather than letting them keep a working page
    // until the next revalidation sweep.
    forceLogoutMember(req, member, "member removed", { reason: "member_removed" });

    res.json({ status: "success" });
  })
);

// ── AI provider keys ────────────────────────────────────────────────────────
/**
 * Priority decides failover order, so a non-number would poison the sort in
 * `routableProviders` and silently scramble which key gets tried first.
 */
function invalidPriority(priority) {
  if (priority === undefined) return null;
  if (!Number.isInteger(priority) || priority < 0) return "priority must be a whole number, 0 or more";
  return null;
}

const duplicateKey = (res) =>
  res.status(409).json({
    status: "error",
    message: "this organization already has that key — add a different one",
    code: "duplicate_key",
  });

/** Shapes a provider entry for the console — the credential itself never leaves the model. */
const toProvider = (entry) => ({
  id: entry._id,
  provider: entry.provider,
  label: entry.label,
  keyHint: entry.keyHint,
  orgId: entry.orgId,
  enabled: entry.enabled,
  priority: entry.priority,
  health: entry.health,
  createdAt: entry.createdAt,
});

router.get(
  "/organizations/:id/ai-providers",
  handle(async (req, res) => {
    // Sorted the way routableProviders() will try them, so the console lists
    // them in the order they actually run rather than in insertion order.
    const providers = [...req.tenant.aiProviders].sort((a, b) => a.priority - b.priority);
    res.json({ status: "success", providers: providers.map(toProvider) });
  })
);

router.post(
  "/organizations/:id/ai-providers",
  handle(async (req, res) => {
    const { tenant } = req;
    const { provider, label, apiKey, orgId, priority, enabled } = req.body || {};
    if (!Tenant.PROVIDERS.includes(provider)) {
      return bad(res, `provider must be one of: ${Tenant.PROVIDERS.join(", ")}`);
    }
    if (!label?.trim()) return bad(res, "label is required");
    if (!apiKey?.trim()) return bad(res, "apiKey is required");

    const priorityError = invalidPriority(priority);
    if (priorityError) return bad(res, priorityError);

    if (tenant.hasProviderKey(apiKey.trim())) return duplicateKey(res);

    const entry = tenant.addProvider({
      provider,
      label: label.trim(),
      apiKey: apiKey.trim(),
      createdByUserId: req.dbUser?._id,
      priority,
      enabled,
    });
    if (orgId?.trim()) entry.orgId = orgId.trim();

    await tenant.save();

    logRequestAudit(req, {
      tenantId: tenant._id,
      action: "ai_provider.added",
      status: "success",
      targetType: "aiProvider",
      targetId: String(entry._id),
      message: `added ${entry.provider} key "${entry.label}"`,
      metadata: { provider: entry.provider, label: entry.label, keyHint: entry.keyHint, priority: entry.priority, enabled: entry.enabled },
    });

    res.status(201).json({ status: "success", provider: toProvider(entry) });
  })
);

router.patch(
  "/organizations/:id/ai-providers/:providerId",
  handle(async (req, res) => {
    const { tenant } = req;
    const { providerId } = req.params;

    const entry = tenant.aiProviders.id(providerId);
    if (!entry) return notFound(res, "provider");

    const { label, apiKey, orgId, priority, enabled } = req.body || {};

    const priorityError = invalidPriority(priority);
    if (priorityError) return bad(res, priorityError);

    // Rotating onto a key another entry already holds would create the
    // duplicate the POST path refuses, so it is refused here too.
    if (apiKey?.trim() && tenant.hasProviderKey(apiKey.trim(), { exceptId: providerId })) return duplicateKey(res);

    const before = { label: entry.label, orgId: entry.orgId, priority: entry.priority, enabled: entry.enabled, keyHint: entry.keyHint };
    const keyRotated = Boolean(apiKey?.trim());

    if (label !== undefined) entry.label = label.trim();
    if (orgId !== undefined) entry.orgId = orgId.trim() || null;
    if (priority !== undefined) entry.priority = priority;
    if (enabled !== undefined) entry.enabled = enabled;
    // A fresh key rotates in place so routing history and health stats survive.
    if (keyRotated) tenant.replaceProviderKey(providerId, apiKey.trim());

    await tenant.save();

    logRequestAudit(req, {
      tenantId: tenant._id,
      action: "ai_provider.updated",
      status: "success",
      targetType: "aiProvider",
      targetId: String(entry._id),
      message: `updated ${entry.provider} key "${entry.label}"${keyRotated ? " (key rotated)" : ""}`,
      metadata: {
        before,
        after: { label: entry.label, orgId: entry.orgId, priority: entry.priority, enabled: entry.enabled, keyHint: entry.keyHint },
        keyRotated,
      },
    });

    res.json({ status: "success", provider: toProvider(entry) });
  })
);

router.delete(
  "/organizations/:id/ai-providers/:providerId",
  handle(async (req, res) => {
    const { tenant } = req;

    const entry = tenant.aiProviders.id(req.params.providerId);
    if (!entry) return notFound(res, "provider");

    // Captured before `deleteOne()` detaches the subdocument — nothing on it
    // is readable afterwards.
    const removed = { provider: entry.provider, label: entry.label, keyHint: entry.keyHint };

    entry.deleteOne();
    await tenant.save();

    logRequestAudit(req, {
      tenantId: tenant._id,
      action: "ai_provider.deleted",
      status: "success",
      targetType: "aiProvider",
      targetId: String(req.params.providerId),
      message: `deleted ${removed.provider} key "${removed.label}"`,
      metadata: removed,
    });

    res.json({ status: "success" });
  })
);

// ── updates to users ────────────────────────────────────────────────────────
// What changed on the site, sent to everyone, one organization, or picked
// people: on their screen, as a system notification, by email, or any mix.
router.get("/announcements/status", (req, res) => res.json({ status: "success", emailConfigured: mailer.configured(), systemConfigured: push.configured() }));

router.post(
  "/announcements",
  handle(async (req, res) => {
    const { title, message, html, audience, pages = [], images = [], inApp = true, email = false, system = false } = req.body || {};
    if (!title?.trim() || !message?.trim()) return bad(res, "a title and a message are required");
    if (html != null && (typeof html !== "string" || html.length > 20000)) return bad(res, "that message has too much formatting: shorten it or clear some");
    // Only paths on this site: people are sent wherever these point.
    if (!Array.isArray(pages) || pages.length > 4 || !pages.every((page) => typeof page === "string" && /^\/[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(page)))
      return bad(res, "choose up to 4 pages of the site");
    const pictures = Array.isArray(images) ? images.map((image) => parseDataUri(typeof image === "string" ? image : "")) : [null];
    if (pictures.length > 4 || !pictures.every((picture) => ["image/jpeg", "image/png", "image/webp"].includes(picture?.mimeType)))
      return bad(res, "add up to 4 screenshots (JPEG, PNG or WebP)");
    if (!inApp && !email && !system) return bad(res, "choose at least one way to send it");
    if (system && !push.configured()) return bad(res, "system notifications aren't set up on the server yet (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT)");
    if (email && !mailer.configured()) return bad(res, "email isn't set up on the server yet (SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM)");

    const filter = { deletedAt: null, status: { $in: ["active", "invited"] } };
    if (audience?.kind === "org") {
      const ids = (audience.tenantIds || []).filter(isId);
      if (!ids.length) return bad(res, "choose at least one organization");
      filter.tenantId = { $in: ids };
    } else if (audience?.kind === "users") {
      const ids = (audience.userIds || []).filter(isId);
      if (!ids.length) return bad(res, "choose at least one person");
      filter._id = { $in: ids };
    } else if (audience?.kind !== "all") {
      return bad(res, "audience must be all, org or users");
    }

    const people = await User.find(filter).select("email tenantId").lean();
    if (!people.length) return bad(res, "no members match that audience");

    const cleanTitle = title.trim().slice(0, 140);
    const cleanMessage = message.trim().slice(0, 4000);
    const cleanHtml = html ? cleanUpdateHtml(html) : null;

    let imageUrls = [];
    if (inApp || system) {
      // Stored once and shared by every recipient's row, before anyone is told: a failed upload sends nothing.
      const stored = await Promise.all(
        pictures.map((image) =>
          uploadLibraryImage({ tenantId: "sparkle", userId: "super-admin", collection: "updates", id: new mongoose.Types.ObjectId(), image, logTag: "updates" })
        )
      );
      imageUrls = stored.map((picture) => picture.url);
    }

    if (inApp) {
      const rows = await Notification.insertMany(
        people.map((person) => ({ userId: person._id, tenantId: person.tenantId, title: cleanTitle, body: cleanMessage, html: cleanHtml, pages, images: imageUrls, sentBy: req.appUser?.email ?? null }))
      );
      rows.forEach((row) => emitToUser(String(row.userId), "notification:new", { id: row._id, title: row.title, body: row.body, html: row.html ?? undefined, pages: row.pages, images: row.images, createdAt: row.createdAt, read: false }));
    }

    // Cut short: a push service refuses more than 4 KB, and the pop-up shows a few lines anyway.
    const notified = system
      ? await push.sendPush(
          people.map((person) => person._id),
          { title: cleanTitle, body: cleanMessage.slice(0, 200), url: pages[0] ?? "/", image: imageUrls[0] }
        )
      : 0;

    // A few at a time: a mail server throttles a burst, and one bad address must not stop the rest.
    const failed = [];
    let emailed = 0;
    if (email) {
      for (let i = 0; i < people.length; i += 5) {
        await Promise.all(
          people.slice(i, i + 5).map((person) =>
            mailer.sendMail({ to: person.email, subject: cleanTitle, text: cleanMessage, html: cleanHtml }).then(
              () => void (emailed += 1),
              () => void failed.push(person.email)
            )
          )
        );
      }
    }

    logRequestAudit(req, {
      action: "announcement.sent",
      status: failed.length === people.length && email && !inApp && !notified ? "failure" : "success",
      message: `sent "${cleanTitle}" to ${people.length} member(s)`,
      metadata: { audience: audience.kind, recipients: people.length, inApp: Boolean(inApp), notified, emailed, failed: failed.length },
    });

    res.json({ status: "success", recipients: people.length, inApp: Boolean(inApp), notified, emailed, failed });
  })
);

module.exports = router;
