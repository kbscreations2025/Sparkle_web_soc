const webpush = require("web-push");
const PushSubscription = require("../models/pushSubscription");

/**
 * System notifications (web push), the kind the operating system shows with
 * the site closed. Configured by VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and
 * VAPID_SUBJECT; with any missing, `configured()` is false and nothing is sent.
 */
const configured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);

/** The browsers' own push services. This server posts to these addresses, so a member can't point it anywhere else. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com))$/;

function isPushEndpoint(value) {
  if (typeof value !== "string" || value.length > 2000 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.port && PUSH_HOSTS.test(url.hostname);
}

/** Sends to every browser these people turned notifications on in. Returns how many people it reached. */
async function sendPush(userIds, payload) {
  const devices = await PushSubscription.find({ userId: { $in: userIds } }).lean();
  const body = JSON.stringify(payload);
  const options = {
    timeout: 10_000,
    vapidDetails: { subject: process.env.VAPID_SUBJECT, publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY },
  };
  const reached = new Set();
  const gone = [];
  for (let i = 0; i < devices.length; i += 50) {
    await Promise.all(
      devices.slice(i, i + 50).map(async (device) => {
        try {
          await webpush.sendNotification({ endpoint: device.endpoint, keys: device.keys }, body, options);
          reached.add(String(device.userId));
        } catch (err) {
          // How a push service says the browser turned notifications off.
          if (err.statusCode === 404 || err.statusCode === 410) gone.push(device._id);
          else console.error("push failed:", err.statusCode ?? "", err.message);
        }
      })
    );
  }
  if (gone.length) await PushSubscription.deleteMany({ _id: { $in: gone } });
  return reached.size;
}

module.exports = { configured, isPushEndpoint, sendPush };
