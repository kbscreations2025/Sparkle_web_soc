/** Where the public page's opening is found, and what marks a visitor as having seen it: for the page's own script (app/l/[slug]/page.tsx) and the opening itself. */
export const PRELOADER_ID = "lb-preloader";
export const seenKey = (slug: string) => `sparkle-lookbook-opened:${slug}`;
