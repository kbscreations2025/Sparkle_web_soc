"use client";

import { useState, type DragEvent } from "react";

/**
 * A box files can be dropped on: spread `dropProps` on it, and light it with
 * `uploadFrame` while `dragging`.
 *
 * `onDrop` gets the whole transfer rather than its files, because a dropped
 * folder can only be read from there (Collection Story takes folders).
 */
export function useFileDrop(onDrop: (transfer: DataTransfer) => void) {
  const [dragging, setDragging] = useState(false);

  return {
    dragging,
    dropProps: {
      onDragOver: (event: DragEvent) => {
        event.preventDefault();
        setDragging(true);
      },
      onDragLeave: () => setDragging(false),
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        onDrop(event.dataTransfer);
      },
    },
  };
}
