// node --test src/services/push.test.js (touches no database and sends nothing)
const test = require("node:test");
const assert = require("node:assert");
// The package locks its exports, so the stand-in goes in before push.js loads it.
require("web-push");
require.cache[require.resolve("web-push")].exports = {
  sendNotification: async ({ endpoint }) => {
    if (endpoint !== "ok") throw Object.assign(new Error("refused"), { statusCode: Number(endpoint) });
  },
};
const PushSubscription = require("../models/pushSubscription");
const { isPushEndpoint, sendPush } = require("./push");

test("only the browsers' push services are accepted", () => {
  for (const good of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://web.push.apple.com/abc",
  ])
    assert.ok(isPushEndpoint(good), good);
  for (const bad of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://localhost/x",
    "https://169.254.169.254/x",
    "https://evilpush.apple.com.example.com/x",
    "https://evilnotify.windows.com/x",
    "https://fcm.googleapis.com@example.com/x",
    "nonsense",
    undefined,
  ])
    assert.ok(!isPushEndpoint(bad), String(bad));
});

test("counts people rather than devices, and forgets browsers that turned it off", async (t) => {
  const devices = [
    { _id: 1, userId: "a", endpoint: "ok" },
    { _id: 2, userId: "a", endpoint: "ok" },
    { _id: 3, userId: "b", endpoint: "410" },
    { _id: 4, userId: "c", endpoint: "500" },
  ];
  let removed;
  t.mock.method(PushSubscription, "find", () => ({ lean: async () => devices }));
  t.mock.method(PushSubscription, "deleteMany", async (filter) => void (removed = filter._id.$in));
  t.mock.method(console, "error", () => {});
  assert.strictEqual(await sendPush(["a", "b", "c"], { title: "Hi" }), 1);
  assert.deepStrictEqual(removed, [3]);
});
