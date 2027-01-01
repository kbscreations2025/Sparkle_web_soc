"use client";

import { useMemo } from "react";
import { motion } from "framer-motion";
import { ToolCard } from "@/components/ToolCard";
import { useAuth } from "@/lib/auth-context";
import { cardMotion, gridMotion } from "@/lib/cardMotion";
import { can } from "@/lib/permissions";
import { TOOLS } from "@/lib/nav";

/** Cards in the first row are above the fold — load them eagerly for a faster paint. */
const EAGER_CARD_COUNT = 3;

export default function DashboardPage() {
  const { user } = useAuth();
  const granted = useMemo(() => TOOLS.filter((tool) => can(user, tool.permission)), [user]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="max-w-6xl mx-auto space-y-8">
        {granted.length === 0 && (
          <p className="text-muted text-sm">
            No tools have been enabled for your account yet. Ask an admin to grant you access.
          </p>
        )}
        <motion.div variants={gridMotion} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* ToolCard reads only the props it declares, so the extra
              `permission` field rides along harmlessly. */}
          {granted.map((tool, index) => (
            <motion.div key={tool.id} variants={cardMotion}>
              <ToolCard {...tool} priority={index < EAGER_CARD_COUNT} />
            </motion.div>
          ))}
        </motion.div>
      </div>
    </div>
  );
}
