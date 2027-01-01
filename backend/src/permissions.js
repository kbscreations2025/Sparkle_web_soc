// Authorization primitives. `role` is never an input here — it is a display
// label only, and reading it in a decision would silently reintroduce the
// role-based model that `permissions` replaces.

// Grants are dot-separated, with `*` standing in for exactly one segment:
// "tool.*.run" grants "tool.cleaning.run" but not "tool.cleaning.run.batch".
function grantMatches(grant, required) {
  const grantParts = grant.split(".");
  const requiredParts = required.split(".");
  if (grantParts.length !== requiredParts.length) return false;
  return grantParts.every((part, i) => part === "*" || part === requiredParts[i]);
}

function hasPermission(user, required) {
  if (!user || user.status !== "active") return false;
  if (user.isPlatformAdmin) return true; // platform staff bypass; never true for a customer
  return (user.permissions || []).some((grant) => grantMatches(grant, required));
}

/**
 * Whose live rows a History-style list may show, as a Mongo filter on the
 * caller's own tenant. History and the upload boxes' library both read
 * through this — one filter, so the two can never disagree about who sees
 * what.
 *
 * Own work only, unless the caller both holds `result.read.others` and asks
 * for `scope=team` — the permission decides *whether* a "Whole team" toggle
 * can do anything, `dataScope` decides how far it reaches once it's flipped.
 */
function reachFilter(user, wantsTeam) {
  const filter = { tenantId: user.tenantId, deletedAt: null };
  if (!wantsTeam || !hasPermission(user, "result.read.others")) {
    filter.userId = user._id;
    return filter;
  }

  const scope = user.dataScope || { kind: "own" };
  if (scope.kind === "selected") {
    filter.userId = { $in: [user._id, ...(scope.userIds || [])] };
  } else if (scope.kind === "own") {
    filter.userId = user._id;
  }
  // kind === "organization" adds no userId clause — the whole tenant is in reach.
  if (scope.notBefore) filter.createdAt = { $gte: scope.notBefore };
  return filter;
}

module.exports = { hasPermission, reachFilter };
