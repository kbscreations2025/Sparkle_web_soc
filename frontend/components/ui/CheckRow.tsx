import type { ReactNode } from "react";

/**
 * One tick box in a filter's checklist. `pinned` is the row kept first and
 * apart from the rest: the viewer's own "Myself".
 */
export function CheckRow({
  checked,
  onToggle,
  pinned = false,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  pinned?: boolean;
  children: ReactNode;
}) {
  return (
    <label
      className={
        pinned
          ? "flex cursor-pointer items-center gap-2 border-b border-white/5 px-3 py-1.5 text-xs font-medium text-cream hover:bg-white/[0.05]"
          : "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs text-cream hover:bg-white/[0.05]"
      }
    >
      <input type="checkbox" checked={checked} onChange={onToggle} style={{ accentColor: "var(--color-gold)" }} />
      {children}
    </label>
  );
}
