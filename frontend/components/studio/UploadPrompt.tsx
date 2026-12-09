import { ImagePlus, Upload, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The one look every jewellery upload in the studio shares, so the place a photo goes is the same on
 * every tool and stands out on the page: a gold dashed frame on a warm tint, a gold badge, a plain
 * request and a gold button. Each upload keeps its own behaviour (one photo, many, named slots); only
 * how it looks while it waits for a photo comes from here.
 */

/** An upload's frame: empty and inviting, lit while a file is dragged over it, or quiet once it holds its photo. */
export function uploadFrame({ dragging, filled, disabled }: { dragging?: boolean; filled?: boolean; disabled?: boolean } = {}) {
  return cn(
    // A named group, so the button inside answers to the whole box being hovered.
    "group/upload border-2 border-dashed transition-colors",
    dragging
      ? "border-gold bg-gold/[0.12]"
      : filled
        ? "border-white/[0.10] bg-white/[0.02]"
        : // White (the cards' own surface) so it stands out on the page at a glance; the border darkens on hover.
          "border-gold/50 bg-surface-raised hover:border-gold/80",
    disabled && "pointer-events-none opacity-50"
  );
}

/** The gold badge at the heart of every empty upload. */
export function UploadBadge({ icon: Icon = ImagePlus, size = "md" }: { icon?: LucideIcon; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold ring-4 ring-gold/[0.07]",
        size === "lg" ? "h-12 w-12" : size === "md" ? "h-9 w-9" : "h-7 w-7"
      )}
    >
      <Icon size={size === "lg" ? 22 : size === "md" ? 17 : 14} />
    </span>
  );
}

/** What a large upload box says: the request, how to give it, a gold button, and a hint. Goes inside an `uploadFrame`. */
export function UploadPrompt({
  title,
  library,
  action = "Choose photo",
  hint,
  dragging,
  icon,
}: {
  /** What to upload, as the box asks for it: "Upload a jewellery photo". */
  title: string;
  /** Whether a click also offers the library (earlier uploads and results). */
  library?: boolean;
  action?: string;
  hint?: string;
  dragging?: boolean;
  icon?: LucideIcon;
}) {
  return (
    <>
      <UploadBadge icon={icon} size="lg" />
      <p className="text-[15px] font-semibold text-cream">{dragging ? "Drop to upload" : title}</p>
      <p className="text-[12px] text-muted">
        {library ? "Drag and drop here, or click to upload or pick from your library" : "Drag and drop here, or click to choose"}
      </p>
      {/* Looks like a button; the whole box is the click target. Espresso on the white box, gold kept for the
          frame and badge (the theme's text colour and card colour, so the dark theme gets a light button). */}
      <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-cream px-4 py-1.5 text-[12px] font-semibold text-surface-raised shadow-sm transition-opacity group-hover/upload:opacity-90">
        <Upload size={13} /> {action}
      </span>
      {hint && <p className="max-w-md text-[11px] text-faint">{hint}</p>}
    </>
  );
}

/** What a small upload slot says: the badge and what to add. Goes inside an `uploadFrame`. */
export function UploadSlotFace({ label = "Add photo", icon }: { label?: string; icon?: LucideIcon }) {
  return (
    <>
      <UploadBadge icon={icon} size="md" />
      <span className="text-[11px] font-medium text-cream">{label}</span>
    </>
  );
}
