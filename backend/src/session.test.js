// node --test src/session.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

// The central login: one good token, handed out by a refresh.
const calls = { verify: 0, refresh: 0 };
let refused = false;
Object.assign(require("./loginApi"), {
  verifyToken: async (token) => {
    calls.verify += 1;
    if (token !== "fresh") throw Object.assign(new Error("expired"), { response: { status: 401 } });
    return { status: "success", user_id: "u" };
  },
  refreshToken: async () => {
    calls.refresh += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (refused) throw Object.assign(new Error("revoked"), { response: { status: 401 } });
    return { status: "success", access_token: "fresh" };
  },
});
const { checkSession } = require("./session");
const several = (token, refresh) => Promise.all(Array.from({ length: 6 }, () => checkSession(token, refresh)));

test("a page's requests share one refresh when the token has run out", async () => {
  const sessions = await several("old", "r1");
  assert.ok(sessions.every((session) => session.status === "ok" && session.accessToken === "fresh"));
  assert.deepEqual(calls, { verify: 2, refresh: 1 });
});

test("a refused refresh ends the session for all of them, and is asked again next time", async () => {
  refused = true;
  assert.ok((await several("old2", "r2")).every((session) => session.status === "invalid"));
  refused = false;
  assert.equal((await checkSession("old2", "r2")).status, "ok");
});
