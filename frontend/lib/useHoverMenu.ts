"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useCanHover } from "@/lib/useCanHover";

/**
 * A header menu that opens under the mouse, and on a tap where there is none.
 * Spread `hover` on whatever should hold it open, and give `onClick` to its button.
 */
export function useHoverMenu() {
  const [open, setOpen] = useState(false);
  const canHover = useCanHover();

  // Closing is delayed so the cursor can cross the gap between the button and
  // the panel without the menu vanishing underneath it.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  function show() {
    clearTimeout(closeTimer.current);
    setOpen(true);
  }

  function closeSoon() {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 180);
  }

  const close = useCallback(() => setOpen(false), []);

  return {
    open,
    close,
    // Hover only where there is a real pointer; touch devices tap to toggle.
    hover: canHover ? { onMouseEnter: show, onMouseLeave: closeSoon } : {},
    // With hover, a click only opens: the hover already did, and a toggle
    // would close it. Without hover the tap is the whole interaction.
    onClick: canHover ? show : () => setOpen((value) => !value),
  };
}
