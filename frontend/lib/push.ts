import { getPushKey, removePushSubscription, savePushSubscription } from "./api";

/** Whose notifications this browser shows, kept through sign-out so the same person gets them back on return. */
const OWNER_KEY = "sparkle:push-owner";

export type PushState = "unsupported" | "needs-install" | "blocked" | "off" | "on";

function owner() {
  try {
    return window.localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

function setOwner(userId: string | null) {
  try {
    if (userId) window.localStorage.setItem(OWNER_KEY, userId);
    else window.localStorage.removeItem(OWNER_KEY);
  } catch {
    // Storage blocked: notifications last until the next page load.
  }
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function currentSubscription() {
  const registration = supported() ? await navigator.serviceWorker.getRegistration() : undefined;
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function getPushState(userId: string): Promise<PushState> {
  // An iPhone browser tab has no push at all; the same site opened from the Home Screen does.
  if (!supported()) return /iPhone|iPad/.test(navigator.userAgent) ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return owner() === userId && (await currentSubscription()) ? "on" : "off";
}

async function subscribe(userId: string) {
  const { publicKey, message } = await getPushKey();
  if (!publicKey) throw new Error(message || "Not set up on the server yet.");
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  // A leftover one may be someone else's, or made with an older server key.
  await releasePush();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  const saved = await savePushSubscription(subscription.toJSON());
  if (saved.status !== "success") {
    await subscription.unsubscribe();
    throw new Error(saved.message || "Couldn't turn notifications on.");
  }
  setOwner(userId);
}

/** Asks the browser's permission, so call it straight from a click. */
export async function turnPushOn(userId: string) {
  if ((await Notification.requestPermission()) === "granted") await subscribe(userId);
}

export async function turnPushOff() {
  setOwner(null);
  await releasePush();
}

/** Signing out: stops them on this browser, remembering whose they were. */
export async function releasePush() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  // If this doesn't get through, the push service reports the browser gone at a later send.
  void removePushSubscription(subscription.endpoint);
  await subscription.unsubscribe();
}

/** Signing in: back on for the person who had them on, off if they were someone else's. */
export async function syncPush(userId: string) {
  const subscription = await currentSubscription();
  if (owner() !== userId) await releasePush();
  else if (!subscription && supported() && Notification.permission === "granted") await subscribe(userId);
}
