"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * Closes something on Escape.
 *
 * Every overlay in the app had its own copy of this effect, and they had
 * drifted: some listened while closed, some re-bound on every render because
 * the handler wasn't in the dependency list. One hook, bound only while
 * `active`, keeps them identical — and keeps a closed overlay from holding a
 * listener at all.
 */
export function useEscapeKey(onEscape: () => void, active = true) {
  useEffect(() => {
    if (!active) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onEscape();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onEscape, active]);
}

/**
 * Closes a menu, popover or rail on Escape or a click outside it.
 *
 * The two go together — a dropdown that closes on one but not the other
 * feels broken — and every menu in the app had written the pair by hand.
 * Nothing is bound while `open` is false, so a page full of closed menus
 * costs no listeners at all.
 */
export function useDismissable(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onDismiss: () => void,
  /** A second element that counts as "inside" — e.g. a panel portalled out of `ref`. */
  alsoInside?: RefObject<HTMLElement | null>
) {
  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !alsoInside?.current?.contains(target)) onDismiss();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onDismiss();
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [ref, open, onDismiss, alsoInside]);
}

/** A dropdown's open state and the element it lives in, closed again by Escape or a click outside `rootRef`. */
export function useDropdown<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<T>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismissable(rootRef, open, close);

  return { open, toggleOpen: () => setOpen((current) => !current), close, rootRef };
}
