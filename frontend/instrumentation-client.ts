/**
 * A stored picture that isn't in the bucket shows "No image" instead of the
 * browser's broken-picture mark. One listener for every page: an image's
 * `error` doesn't bubble, but it can be caught on its way down.
 */
const NO_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice">' +
    '<rect width="400" height="400" fill="#8c7050" fill-opacity=".14"/>' +
    '<text x="200" y="211" text-anchor="middle" font-family="system-ui,sans-serif" font-size="32" fill="#8c7050">No image</text></svg>'
)}`;

function replaceIfMissing(img: HTMLImageElement) {
  const failed = img.src;
  if (!failed.includes(".r2.dev/")) return;
  // A small copy that isn't there falls back to the larger one by itself (lib/thumbnail.ts), so give that its turn.
  setTimeout(() => {
    if (img.src !== failed || !img.complete || img.naturalWidth) return;
    img.removeAttribute("srcset");
    img.src = NO_IMAGE;
  }, 300);
}

document.addEventListener("error", ({ target }) => target instanceof HTMLImageElement && replaceIfMissing(target), true);
// Pictures in the page's own HTML may have failed before this ran.
for (const img of document.images) if (img.complete && !img.naturalWidth) replaceIfMissing(img);
