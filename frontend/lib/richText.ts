/**
 * The formatted text of an update: a small, fixed set of HTML tags. The server
 * enforces the same set (backend/src/services/updateHtml.js): change them together.
 */

/** Readable on both the light and the dark theme. */
export const TEXT_COLORS = [
  { label: "Gold", value: "#a07828" },
  { label: "Red", value: "#d0453a" },
  { label: "Green", value: "#2f8f5b" },
  { label: "Blue", value: "#3b7fc4" },
] as const;

/** How that HTML looks, the same in the editor and in the update people open. */
export const RICH_TEXT_CLASS =
  "break-words text-sm leading-relaxed text-cream [&_a]:text-gold [&_a]:underline [&_h3]:text-base [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5";

/** Every tag kept, by what it becomes. Anything else is dropped and its text kept. */
const TAGS: Record<string, string> = {
  B: "b", STRONG: "b", I: "i", EM: "i", U: "u", S: "s", STRIKE: "s", DEL: "s",
  H1: "h3", H2: "h3", H3: "h3", H4: "h3", H5: "h3", H6: "h3",
  UL: "ul", OL: "ol", LI: "li", BR: "br", A: "a", FONT: "font",
  DIV: "div", P: "div", TR: "div", BLOCKQUOTE: "div", PRE: "div", SECTION: "div", ARTICLE: "div",
};
/** Dropped with everything inside them. */
const HIDDEN = new Set(["SCRIPT", "STYLE", "TITLE", "TEMPLATE", "NOSCRIPT"]);

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html").body;

/** A web or email address as a link, or null if it isn't one. "sparkle.com" gets its https://. */
export function toLink(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  const url = /^(https?:\/\/|mailto:)/i.test(text) ? text : /^[^/@]+@[^/@]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
  return URL.canParse(url) ? new URL(url).href : null;
}

function tagFor(element: HTMLElement) {
  const weight = element.style?.fontWeight;
  // Google Docs wraps a whole copy in a <b> that isn't bold, and marks what is with a styled <span>.
  if (element.tagName === "B" && (weight === "normal" || weight === "400")) return undefined;
  if (element.tagName === "SPAN") return weight === "bold" || Number(weight) >= 600 ? "b" : element.style.fontStyle === "italic" ? "i" : undefined;
  return TAGS[element.tagName];
}

function copy(from: Node, to: HTMLElement) {
  for (const node of from.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) to.append(node.textContent ?? "");
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const element = node as HTMLElement;
    if (HIDDEN.has(element.tagName)) continue;
    const tag = tagFor(element);
    if (!tag) {
      copy(element, to);
      if (element.tagName === "TD") to.append(" ");
      continue;
    }
    const kept = to.ownerDocument.createElement(tag);
    if (tag === "a") {
      const href = toLink(element.getAttribute("href") ?? "");
      if (href) kept.setAttribute("href", href);
      kept.setAttribute("target", "_blank");
      kept.setAttribute("rel", "noopener noreferrer");
    }
    if (tag === "font") {
      const color = element.getAttribute("color")?.toLowerCase();
      if (TEXT_COLORS.some(({ value }) => value === color)) kept.setAttribute("color", color!);
    }
    copy(element, kept);
    to.append(kept);
    // Pasted paragraphs keep the gap between them.
    if (element.tagName === "P" && element.nextElementSibling) to.append(to.ownerDocument.createElement("br"));
  }
}

/** Rebuilds HTML from the kept tags only, so what comes out is safe to put on the page. */
export function cleanHtml(html: string) {
  const body = parse(html);
  const out = body.ownerDocument.createElement("div");
  copy(body, out);
  return out.innerHTML;
}

/** The same words without the formatting: for the bell's list, system notifications and plain email. */
export function htmlToText(html: string) {
  const body = parse(html);
  body.querySelectorAll("br").forEach((line) => line.replaceWith("\n"));
  body.querySelectorAll("li").forEach((item) => item.prepend("• "));
  body.querySelectorAll("div, h3, li").forEach((block) => {
    if (block.previousSibling && !/\n$/.test(block.previousSibling.textContent ?? "")) block.before("\n");
    block.append("\n");
  });
  return (body.textContent ?? "").replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export function textToHtml(text: string) {
  const box = document.createElement("div");
  box.textContent = text;
  return box.innerHTML.replace(/\n/g, "<br>");
}
