"use client";

import { useState } from "react";
import { compressImage } from "./image";
import type { PreviewImage } from "@/components/studio/ImagePreviewLayer";
import type { UploadItem } from "@/components/studio/UploadZone";

/**
 * Turns picked files into the items an `UploadZone` renders.
 *
 * Four pages were doing this identically — mint an id, keep the name,
 * compress to a data URI, in parallel — each with its own try/catch around
 * it. The compression is the part that matters: a phone photo is several
 * megabytes and these travel to the server as base64 inside a JSON body.
 *
 * Rejects on the first unreadable file rather than silently dropping it, so
 * a caller can tell the user why nothing appeared.
 */
export async function filesToUploadItems(files: File[]): Promise<UploadItem[]> {
  return Promise.all(
    files.map(async (file) => ({
      id: crypto.randomUUID(),
      name: file.name,
      dataUrl: await compressImage(file),
    }))
  );
}

/** The message to show when a pick could not be read. */
export function uploadErrorMessage(err: unknown) {
  return err instanceof Error ? err.message : "Could not read that file";
}

/**
 * The photos a run is made from: added, taken off, and opened one at a time
 * for a closer look, where a marked-up copy takes the photo's place.
 *
 * `add` is handed the page's error line each time rather than once: that
 * line belongs to the page's workspace, which can itself need these photos
 * (Lifestyle sends them with every follow-up).
 */
export function useUploadList({
  max = Infinity,
  tooMany = "",
}: {
  max?: number;
  /** What to say when more than `max` are picked; the extra ones are left out. */
  tooMany?: string;
} = {}) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [preview, setPreview] = useState<PreviewImage | null>(null);

  return {
    items,
    add: async (files: File[], onError: (message: string) => void) => {
      try {
        const added = await filesToUploadItems(files);
        setItems((current) => {
          const next = [...current, ...added];
          if (next.length > max) onError(tooMany);
          return next.slice(0, max);
        });
      } catch (err) {
        onError(uploadErrorMessage(err));
      }
    },
    remove: (id: string) => setItems((current) => current.filter((item) => item.id !== id)),
    open: (item: UploadItem) => setPreview({ src: item.dataUrl, key: item.id }),
    /** What the page's `ImagePreviewLayer` takes. */
    preview: {
      preview,
      onClose: () => setPreview(null),
      onSave: (marked: string, key: string) =>
        setItems((current) => current.map((item) => (item.id === key ? { ...item, dataUrl: marked } : item))),
    },
  };
}
