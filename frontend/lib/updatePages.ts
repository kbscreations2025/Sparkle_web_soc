import { TOOLS } from "@/lib/nav";

/** A page an update can point at. Updates store the `href`; name and picture are looked up here. */
export type UpdatePage = { href: string; label: string; image?: string; permission?: string | readonly string[] };

/** A page inside a tool, which has no picture of its own: it borrows the tool's. */
function inside(toolId: string, label: string, href: string): UpdatePage {
  const tool = TOOLS.find((item) => item.id === toolId);
  return { href, label: tool ? `${tool.label} › ${label}` : label, image: tool?.image, permission: tool?.permission };
}

export const UPDATE_PAGES: UpdatePage[] = [
  ...TOOLS.flatMap(({ href, label, image, permission }) => (href ? [{ href, label, image, permission }] : [])),
  inside("cleaning", "Cleaning", "/cleaning/studio"),
  inside("cleaning", "Shank Retouch", "/cleaning/shank"),
  inside("cleaning", "Views Generator", "/cleaning/views"),
  inside("cleaning", "Jewellery Swap", "/cleaning/replace"),
  inside("marketing_kit", "Presentation", "/marketing-kit/presentation"),
  inside("marketing_kit", "Brand Story", "/marketing-kit/brand-story"),
  inside("marketing_kit", "Collection Story", "/marketing-kit/collection-story"),
  inside("marketing_kit", "Line Sheet", "/marketing-kit/line-sheet"),
  inside("marketing_kit", "Campaign Kit", "/marketing-kit/campaign"),
  inside("marketing_kit", "Poster", "/marketing-kit/festive"),
  inside("marketing_kit", "Charm Shots", "/marketing-kit/charms"),
  inside("marketing_kit", "Styled on Model", "/marketing-kit/on-model"),
];
