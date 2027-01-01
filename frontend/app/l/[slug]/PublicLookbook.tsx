"use client";

import { useEffect, useMemo, useRef } from "react";
import { MotionConfig } from "framer-motion";
import { LookbookRenderer } from "@/components/lookbook/LookbookRenderer";
import { Preloader } from "@/components/lookbook/Preloader";
import { safeColor } from "@/lib/lookbook/media";
import { resolveTheme } from "@/lib/lookbook/theme";
import { eventFromTap, track } from "@/lib/lookbook/track";
import type { LookbookDesign } from "@/lib/lookbook/types";

/**
 * The page as a client sees it. The body takes the page's colour too, so a
 * phone's overscroll bounce shows the page rather than the app's own
 * background. Motion follows the phone's setting: with reduced motion on,
 * nothing animates.
 */
export function PublicLookbook({ design, slug }: { design: LookbookDesign; slug: string }) {
  const theme = useMemo(() => resolveTheme(design.theme), [design.theme]);
  const background = safeColor(design.theme.bgColor, "#FFFFFF");
  // One visit per page load, and a record of each tap, for the owner's analytics (lib/lookbook/track.ts).
  // Once per page, even where React runs an effect twice (development), so a visit isn't counted double.
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (counted.current === slug) return;
    counted.current = slug;
    track(slug, [{ type: "view" }]);
  }, [slug]);
  return (
    <MotionConfig reducedMotion="user">
      <style href="sparkle-lookbook-body" precedence="default">{`body{background:${background} !important;}`}</style>
      <Preloader theme={theme} slug={slug} />
      {/* Capture, so a tap is recorded even where a card stops it from bubbling. */}
      <div
        className="contents"
        onClickCapture={(event) => {
          const tap = eventFromTap(event.target);
          if (tap) track(slug, [tap]);
        }}
      >
        <LookbookRenderer design={design} mode="public" className="min-h-svh w-full flex-1" />
      </div>
    </MotionConfig>
  );
}
