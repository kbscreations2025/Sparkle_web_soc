"use client";

import { useEffect, useEffectEvent } from "react";

/** Every upload on screen that takes a paste, oldest first. */
const waiting: object[] = [];

/**
 * Ctrl+V anywhere on the page, for the upload it is rendered beside.
 *
 * With several on screen the one opened last gets the picture, so the library
 * window wins over the page behind it. Where one upload has several boxes,
 * each marked `data-paste-box`, `box` is the one under the pointer.
 */
export function PasteImages({ onFiles, disabled = false }: { onFiles: (images: File[], box?: string) => void; disabled?: boolean }) {
  const give = useEffectEvent((images: File[]) => onFiles(images, document.querySelector<HTMLElement>("[data-paste-box]:hover")?.dataset.pasteBox));

  useEffect(() => {
    if (disabled) return;
    const me = {};
    waiting.push(me);
    const onPaste = (event: ClipboardEvent) => {
      // Already taken by the text box it was pasted into, or copied text that carries a picture of itself.
      if (event.defaultPrevented || waiting.at(-1) !== me || event.clipboardData?.types.includes("text/plain")) return;
      const images = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
      if (!images.length) return;
      event.preventDefault();
      give(images);
    };
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("paste", onPaste);
      waiting.splice(waiting.indexOf(me), 1);
    };
  }, [disabled]);

  return null;
}
