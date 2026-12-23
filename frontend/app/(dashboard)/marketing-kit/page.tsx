"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, CalendarHeart, FileSpreadsheet, Gem, Newspaper, Presentation, Sparkles, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";

const PERMISSION = "tool.marketing_kit.run";

/**
 * Marketing Kit's surfaces. Kits already made are reached through History
 * rather than a rail here.
 */
const SURFACES = [
  {
    id: "presentation",
    label: "Presentation",
    tagline: "Drop anything — Excel, PowerPoint, PDF, Word, photos · a polished deck you refine by chat",
    href: "/marketing-kit/presentation",
    Icon: Presentation,
  },
  {
    id: "brand-story",
    label: "Brand Story",
    tagline: "Photos of one piece · a design narrative written for a catalogue",
    href: "/marketing-kit/brand-story",
    Icon: Gem,
  },
  {
    id: "campaign",
    label: "Campaign Kit",
    tagline: "A model and your jewellery · two lifestyle shots and two studio shots",
    href: "/marketing-kit/campaign",
    Icon: Newspaper,
  },
  {
    id: "collection-story",
    label: "Collection Story",
    tagline: "Several pieces, each with its own sheet · the story and catalog copy for the collection",
    href: "/marketing-kit/collection-story",
    Icon: BookOpen,
  },
  {
    id: "line-sheet",
    label: "Line Sheet",
    tagline: "Excel price list with photos · a ready PowerPoint, four products a slide",
    href: "/marketing-kit/line-sheet",
    Icon: FileSpreadsheet,
  },
  {
    id: "festive",
    label: "Poster",
    tagline: "Up to six pieces in one poster · a collection poster, or styled for Mother's Day, Christmas, Diwali and more",
    href: "/marketing-kit/festive",
    Icon: CalendarHeart,
  },
  {
    id: "charms",
    label: "Charm Shots",
    tagline: "Photos of any number of charms · all of them on one chain, styled in a different scene per image",
    href: "/marketing-kit/charms",
    Icon: Sparkles,
  },
  {
    id: "on-model",
    label: "Styled on Model",
    tagline: "One piece or many — a set, layered pendants, stacked rings, charms · cinematic shots of a model wearing them",
    href: "/marketing-kit/on-model",
    Icon: UserRound,
  },
];

/** The page's sections, in order: the presentation-style stories first, then the image kits. */
const GROUPS = [
  { title: "PPT", ids: ["presentation", "brand-story", "collection-story", "line-sheet"] },
  { title: "Images", ids: ["campaign", "festive", "charms", "on-model"] },
];

export default function MarketingKitPage() {
  const { user } = useAuth();

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Marketing Kit" />;
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="space-y-8">
        {GROUPS.map((group) => (
          <section key={group.title} className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">{group.title}</h2>
            {/* The full width: each group of four on one row from a laptop up. */}
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {SURFACES.filter((surface) => group.ids.includes(surface.id)).map(({ id, label, tagline, href, Icon }) => (
                <li key={id}>
                  <Link
                    href={href}
                    className="group flex h-full flex-col gap-3 rounded-xl border border-black/[0.06] bg-surface-raised p-4 transition-all duration-300 hover:border-gold/[0.35] hover:shadow-[0_8px_30px_rgba(0,0,0,0.06)]"
                  >
                    <Icon size={22} strokeWidth={1.5} className="text-cream" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-cream">{label}</p>
                      <p className="text-[11px] leading-relaxed text-faint">{tagline}</p>
                    </div>
                    <ArrowRight
                      size={14}
                      className="mt-auto text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-gold/70"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
