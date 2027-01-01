"use client";

import { motion } from "framer-motion";
import { CircleDashed, FlaskConical, Replace, Rotate3d, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { cardMotion, gridMotion } from "@/lib/cardMotion";
import { can } from "@/lib/permissions";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";

const CLEANING_PERMISSION = "tool.cleaning.run";

type CleaningMode = {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  href: string;
};

/** What this tool can do. The older /cleaning/new and /cleaning/default have no card: past chats still open there. */
const MODES: CleaningMode[] = [
  {
    id: "studio",
    label: "Cleaning",
    description: "White background, polished metal, one consistent gold — Sparkle Nano Image 2.1, up to 4K",
    icon: FlaskConical,
    href: "/cleaning/studio",
  },
  {
    id: "shank",
    label: "Shank Retouch",
    description: "Cleans and polishes only the ring's band — everything else stays as it is",
    icon: CircleDashed,
    href: "/cleaning/shank",
  },
  {
    id: "views",
    label: "Views Generator",
    description: "Rings, bangles, bracelets, necklaces, earrings or pendants — drop the angles you have, the missing views are made",
    icon: Rotate3d,
    href: "/cleaning/views",
  },
  {
    id: "replacement",
    label: "Jewellery Swap",
    description: "Swap the jewellery in a worn photo — the hand, skin and background stay exactly as they are",
    icon: Replace,
    href: "/cleaning/replace",
  },
];

/** The page's two groups: the full-photo cleanings, then the tools that do one specific job. */
const SECTIONS = [
  { title: "Cleaning", ids: ["studio"] },
  { title: "Retouch & Edit Tools", ids: ["shank", "views", "replacement"] },
];

export default function CleaningPage() {
  const { user } = useAuth();

  // The nav already hides this tool without the grant, but a URL typed straight
  // in would skip that. Not a security boundary — whatever these cards
  // eventually call must check the grant server-side too.
  if (!can(user, CLEANING_PERMISSION)) {
    return <ToolAccessNotice tool="Image Cleaning" />;
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {SECTIONS.map((section) => (
          <section key={section.title} className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">{section.title}</h2>
            <motion.div
              variants={gridMotion}
              initial="hidden"
              animate="show"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              {MODES.filter((mode) => section.ids.includes(mode.id)).map((mode) => (
                <motion.div key={mode.id} variants={cardMotion}>
                  <ModeCard mode={mode} />
                </motion.div>
              ))}
            </motion.div>
          </section>
        ))}
      </div>
    </div>
  );
}

function ModeCard({ mode: { label, description, icon: Icon, href } }: { mode: CleaningMode }) {
  return (
    <Link href={href}>
      <div className="group flex h-32 flex-col justify-between rounded-xl border border-black/[0.06] bg-surface-raised p-4 transition-all duration-300 hover:border-gold/[0.35] hover:shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
        <div className="flex items-start justify-between gap-2">
          <Icon size={22} strokeWidth={1.5} className="text-cream" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-cream">{label}</p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-faint">{description}</p>
        </div>
      </div>
    </Link>
  );
}
