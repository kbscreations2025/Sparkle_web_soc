import { NAV } from "@/lib/nav";

/** `current`: styled as the page you're on even though it links somewhere (a lookbook's name, back to its builder). */
export type Crumb = { label: string; href?: string; current?: boolean };

/** Top-level nav hrefs → label, so a crumb can never disagree with the sidebar. */
const NAV_LABEL_BY_HREF: Record<string, string> = Object.fromEntries(
  NAV.filter((item): item is typeof item & { href: string } => Boolean(item.href)).map((item) => [
    item.href,
    item.label,
  ])
);

/** One level below a tool's own href — pages `useNavItems` doesn't know about. */
const SUB_LABELS: Record<string, string> = {
  "/cleaning/default": "Cleaning 2 (up to 4K)",
  "/cleaning/new": "Cleaning 1 (up to 1K)",
  "/cleaning/studio": "Cleaning",
  "/cleaning/shank": "Shank Retouch",
  "/cleaning/views": "Views Generator",
  "/cleaning/replace": "Jewellery Swap",
  // The cards on the Marketing Kit page — named as the cards name them.
  "/marketing-kit/brand-story": "Brand Story",
  "/marketing-kit/affinity": "Affinity",
  "/marketing-kit/campaign": "Campaign Kit",
  "/marketing-kit/collection-story": "Collection Story",
  "/marketing-kit/festive": "Poster",
  "/marketing-kit/charms": "Charm Shots",
  "/marketing-kit/on-model": "Styled on Model",
  "/marketing-kit/presentation": "Presentation",
  "/marketing-kit/line-sheet": "Line Sheet",
  // Opened from the account menu, and named as it names them.
  "/credits": "Users",
  "/audit-log": "Audit Log",
};

/** Dashboard → tool → sub-page, derived from the current route. */
export function getBreadcrumbs(pathname: string): Crumb[] {
  if (pathname === "/") return [{ label: "Dashboard" }];

  const crumbs: Crumb[] = [{ label: "Dashboard", href: "/" }];

  const topHref = Object.keys(NAV_LABEL_BY_HREF).find(
    (href) => pathname === href || pathname.startsWith(`${href}/`)
  );
  if (topHref) {
    crumbs.push({ label: NAV_LABEL_BY_HREF[topHref], href: pathname === topHref ? undefined : topHref });
  }

  const subLabel = SUB_LABELS[pathname];
  if (subLabel) crumbs.push({ label: subLabel });

  return crumbs;
}
