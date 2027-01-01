import Image from "next/image";
import { cn } from "@/lib/utils";

/** The small copy of an example view, for a box the size of an icon. */
export const viewIcon = (example: string) => example.replace(/([^/]+)\.jpg$/, "icons/$1.webp");

/** The compact row a tool asks "what kind of piece" with, each piece shown by its first view. */
export function PiecePicker<TId extends string>({
  pieces,
  value,
  onChange,
  disabled,
  className,
}: {
  pieces: readonly { id: TId; label: string; views: readonly { example?: string }[] }[];
  value: TId;
  onChange: (id: TId) => void;
  /** Keeps the current piece and greys out the rest. */
  disabled?: boolean;
  /** The grid's columns. */
  className: string;
}) {
  return (
    <div className={cn("grid gap-1.5 lg:gap-2", className)}>
      {pieces.map((entry) => {
        const active = entry.id === value;
        return (
          <button
            key={entry.id}
            type="button"
            onClick={() => onChange(entry.id)}
            disabled={disabled && !active}
            aria-pressed={active}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1 rounded-lg border px-0.5 py-1.5 text-center transition-colors disabled:opacity-50 lg:flex-row lg:gap-2 lg:px-1.5 lg:text-left",
              active ? "border-gold/50 bg-gold/[0.08]" : "border-white/[0.08] bg-surface-raised hover:border-gold/30"
            )}
          >
            <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-md border border-black/[0.06] bg-white">
              <Image src={viewIcon(entry.views[0].example!)} alt="" fill sizes="32px" className="object-contain" />
            </span>
            <span className="min-w-0 max-w-full">
              <span className={cn("block truncate text-[10px] font-medium leading-tight sm:text-[12px]", active ? "text-cream" : "text-muted")}>
                {entry.label}
              </span>
              <span className="hidden text-[10px] leading-tight text-faint sm:block">{entry.views.length} views</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
