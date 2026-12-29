import type { ApiUser } from "./api";

/**
 * How the proxy hands the verified user to the app. It has already called the
 * backend to check the session, so passing the result along with the HTML saves
 * the client from asking the same question a second time on every page load.
 */
export const USER_HEADER = "x-sparkle-user";

/**
 * Set to "unreachable" when the proxy couldn't reach the backend to check the
 * session. The page goes through anyway, and the app opens showing that
 * it's reconnecting instead of blank while it keeps trying in the browser.
 * "unverified" when the user is only who was here last time (USER_COOKIE),
 * shown at once while the browser does the check.
 */
export const SESSION_STATE_HEADER = "x-sparkle-session";

// Base64 because header values must be ASCII and a name may not be.
export function encodeUser(user: ApiUser): string {
  return Buffer.from(JSON.stringify(user), "utf8").toString("base64");
}

/**
 * Who was signed in here last, so the next visit can draw their menu at once
 * instead of a blank screen while the session is checked. It opens nothing:
 * every request for data is checked by the backend, whatever this says.
 */
export const USER_COOKIE = "sp-user";
const USER_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/** In the browser only. Null forgets them, which every sign-out must do. */
export function rememberUser(user: ApiUser | null) {
  const value = user ? btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(user)))) : "";
  document.cookie = `${USER_COOKIE}=${value}; path=/; max-age=${user ? USER_COOKIE_MAX_AGE : 0}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}

export function decodeUser(encoded: string | null): ApiUser | null {
  if (!encoded) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
