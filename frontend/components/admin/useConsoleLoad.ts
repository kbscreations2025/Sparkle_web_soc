"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { getGrantCatalogue, listOrganizations } from "@/lib/api";

/**
 * What Organizations and API Keys both open on: every organization, and the
 * grants and providers there are. Fetched together — neither depends on the
 * other, so one round-trip's worth of waiting rather than two.
 */
export const loadOrgsAndCatalogue = () => Promise.all([listOrganizations(), getGrantCatalogue()]);

/**
 * A console page's fetch: `loading` until the current `request` settles, and the page's
 * `error` line, which later actions on the page set too.
 *
 * `apply` folds the response into the page's state and returns the message to
 * show when the response reports a failure; a request that throws reads as
 * "Could not reach the server". Whatever lands after the page unmounts, or
 * after `request` changes and fetches again, is dropped. `request` must be
 * stable — module-level or memoized — since a new one is a new fetch.
 */
export function useConsoleLoad<T>(request: () => Promise<T>, apply: (result: T) => string | void) {
  /** The request last answered: a new one is loading until it is, with the old answer still on the page. */
  const [settled, setSettled] = useState<typeof request | null>(null);
  const [error, setError] = useState("");
  const onLoaded = useEffectEvent(apply);

  useEffect(() => {
    let cancelled = false;
    request()
      .then((result) => {
        if (cancelled) return;
        const message = onLoaded(result);
        if (message) setError(message);
        setSettled(() => request);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Could not reach the server");
        setSettled(() => request);
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  return { loading: settled !== request, error, setError };
}
