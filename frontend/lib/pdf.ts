import type { PDFPageProxy } from "pdfjs-dist";

/** A PDF opened in the browser. The library is imported lazily, so a page that never sees a PDF never downloads it. */
export async function openPdf(file: File) {
  const pdfjs = await import("pdfjs-dist");
  // The worker is fetched from a CDN pinned to the exact version of the
  // library that asked for it — a mismatch between the two fails at parse
  // time with an error that says nothing about versions.
  pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;
  return pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
}

/** One page drawn at `scale` times its size, as a JPEG data URI. Null where the browser gives no canvas. */
export async function pageToJpeg(page: PDFPageProxy, scale: number, quality: number): Promise<string | null> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const context = canvas.getContext("2d");
  if (!context) return null;

  // White under the page first: a JPEG has no transparency, and an
  // unpainted canvas would come out black behind the drawing.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport, canvas }).promise;
  return canvas.toDataURL("image/jpeg", quality);
}
