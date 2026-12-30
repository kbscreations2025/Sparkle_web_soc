import type { SyntheticEvent } from "react";

/*
 * A picture fades in as it arrives rather than popping up: `ref` and `onLoad`
 * on an <img> with an opacity transition. Set on the element, not in state, so
 * a page of pictures arriving re-renders nothing — and one drawn by the server
 * is only ever hidden by the script that will show it again.
 */

/** Hidden only while there is something to wait for: a picture already in the browser's cache shows at once. */
export const hideUntilLoaded = (img: HTMLImageElement | null) => {
  if (img && !img.complete) img.style.opacity = "0";
};

export const reveal = (event: SyntheticEvent<HTMLImageElement>) => {
  event.currentTarget.style.opacity = "";
};
