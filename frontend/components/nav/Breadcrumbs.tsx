"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, House } from "lucide-react";
import { getBreadcrumbs, type Crumb } from "@/lib/breadcrumbs";
import { cn } from "@/lib/utils";

/**
 * The route trail, so every screen size says which page is open. On desktop
 * it stands in for the logo, which lives at the top of the sidebar; on phones
 * it sits after the logo and menu, truncating rather than wrapping.
 *
 * The first crumb is always "Dashboard" — shown as a home glyph instead of
 * the word, so the trail stays compact once there are two or three levels.
 *
 * A page deeper than the routes can name (a lookbook's analytics) passes the
 * rest of its trail as `extra`, through the header's toolbar slot.
 */
export function Breadcrumbs({ extra = [] }: { extra?: Crumb[] }) {
  const pathname = usePathname();
  const crumbs = [...getBreadcrumbs(pathname), ...extra];

  return (
    <nav
      aria-label="Breadcrumb"
      // Smaller on phones — about the height of the home glyph — so more of
      // the page name fits beside the credits.
      // A container, so the middle crumbs step aside when a page's own
      // buttons leave too little room to read the page's name.
      className="@container flex flex-1 -translate-y-px items-center gap-1 min-w-0 text-[10.5px] md:text-xs ml-1 md:ml-3"
    >
      {crumbs.map((crumb, index) => {
        const isHome = index === 0;
        const isLast = index === crumbs.length - 1;
        // On a phone a middle crumb shrinks to its first word and a dot
        // ("Image Cleaning" → "Image."), so the page you are actually on
        // keeps as much of its name as it can.
        const isMiddle = index > 0 && !isLast;
        // Bold for the page you're on: the last crumb, unless it is a link
        // that isn't marked `current`. A middle crumb that isn't a link (a
        // section with no page of its own) stays muted like its neighbours.
        const isCurrent = isLast && (!crumb.href || crumb.current);
        const content = isHome ? (
          <House size={12} aria-label={crumb.label} />
        ) : isMiddle ? (
          <>
            <span className="md:hidden" title={crumb.label}>
              {crumb.label.split(" ")[0]}.
            </span>
            <span className="hidden truncate md:inline">{crumb.label}</span>
          </>
        ) : (
          <span className="truncate">{crumb.label}</span>
        );

        return (
          <span key={index} className={cn("flex items-center gap-1", isHome ? "shrink-0" : "min-w-0", isMiddle && "@max-[150px]:hidden")}>
            {index > 0 && <ChevronRight size={11} className="shrink-0 text-faint" />}
            {crumb.href ? (
              <Link
                href={crumb.href}
                className={cn("flex items-center truncate transition-colors", isHome && "-m-2.5 p-2.5", isCurrent ? "font-medium text-cream hover:text-gold" : "text-muted hover:text-cream")}
              >
                {content}
              </Link>
            ) : (
              <span className={cn("flex items-center truncate", isCurrent ? "font-medium text-cream" : "text-muted")}>{content}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
