"use client";

import { DraftingCompass } from "lucide-react";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { UploadBadge } from "@/components/studio/UploadPrompt";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";

const PERMISSION = "tool.cad_to_render.run";

/** Corel / CAD to Render: its place in the menu and its permission. What the page does is still to come. */
export default function CadToRenderPage() {
  const { user } = useAuth();

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Corel / CAD to Render" />;
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <UploadBadge icon={DraftingCompass} size="lg" />
      <div>
        <p className="text-[15px] font-semibold text-cream">Coming soon</p>
        <p className="mt-1 max-w-xs text-xs text-faint">
          This page will turn your Corel or CAD drawing into rendered pictures, in the views you pick.
        </p>
      </div>
    </div>
  );
}
