"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Info } from "lucide-react";
import { useDismissable } from "@/lib/useEscapeKey";
import { cn } from "@/lib/utils";

/*
 * The builder's form controls, drawn in Sparkle's own colours (they sit in
 * the app, not on the page being built) and compact enough for a side panel.
 */

export function Section({
  title,
  children,
  defaultOpen = true,
  aside,
  openSignal,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  aside?: ReactNode;
  /** Changing it opens the section, e.g. to show a control the person just asked for. */
  openSignal?: number;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);
  return (
    <section className="border-b border-white/[0.06] last:border-b-0">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button type="button" onClick={() => setOpen((value) => !value)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          <ChevronDown size={13} className={cn("shrink-0 text-faint transition-transform", !open && "-rotate-90")} />
          <span className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{title}</span>
        </button>
        {aside}
      </div>
      {open && <div className="space-y-2.5 px-3 pb-3">{children}</div>}
    </section>
  );
}

/** A small "i" that says in a tooltip what a setting does, so the panel itself stays short. */
export function Hint({ text }: { text: string }) {
  return (
    <span title={text} aria-label={text} tabIndex={0} className="inline-flex shrink-0 cursor-help text-faint outline-none hover:text-gold focus-visible:text-gold">
      <Info size={11} />
    </span>
  );
}

/**
 * A setting and its name.
 *
 * On a phone (below `sm`) the name sits to the left of the control, one line per setting, so the
 * small drawer shows twice as much; from `sm` up it sits above, as before. The control's wrapper
 * is `display: contents` from `sm` up, so the larger layouts are exactly what they were.
 */
export function Field({ label, hint, children, inline = false }: { label: string; hint?: string; children: ReactNode; inline?: boolean }) {
  if (inline) {
    return (
      <div data-field={label} className="flex items-center justify-between gap-2 rounded-md transition-shadow">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <p className="truncate text-[11px] font-medium text-cream">{label}</p>
          {hint && <Hint text={hint} />}
        </div>
        {children}
      </div>
    );
  }
  return (
    <div data-field={label} className="space-y-1 rounded-md transition-shadow max-sm:flex max-sm:items-start max-sm:gap-2 max-sm:space-y-0">
      <div className="flex min-w-0 items-center gap-1 max-sm:w-[4.75rem] max-sm:shrink-0 max-sm:flex-wrap max-sm:pt-1.5">
        <p className="text-[11px] font-medium leading-tight text-cream sm:truncate">{label}</p>
        {hint && <Hint text={hint} />}
      </div>
      <div className="min-w-0 space-y-1 max-sm:flex-1 sm:contents">{children}</div>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  columns,
  stack = false,
  itemWidth,
}: {
  value: T;
  /** `icon` sits before the (short) label; `title` is the tooltip, for an icon on its own or a word that needs saying more fully. */
  options: { id: T; label?: ReactNode; icon?: ReactNode; title?: string }[];
  onChange: (value: T) => void;
  /** Wraps into a grid of this many columns instead of one row. */
  columns?: number;
  /** Icon above a tiny label: how a row of four or five choices fits the narrow panel. */
  stack?: boolean;
  /**
   * Every choice this wide (a CSS length), and the group only as wide as they are, so buttons are
   * the same size on a phone, a tablet and the desktop panel, and groups can sit side by side.
   */
  itemWidth?: string;
}) {
  return (
    <div
      className={cn(
        "gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5",
        // Fixed-size buttons never shrink: in a panel too narrow for the row they wrap to a second line.
        itemWidth ? "inline-flex max-w-full flex-wrap" : columns ? "grid" : "flex"
      )}
      style={
        itemWidth
          ? undefined
          : columns
            ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }
            : undefined
      }
      role="radiogroup"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          title={option.title ?? (typeof option.label === "string" ? option.label : undefined)}
          aria-label={option.title ?? (typeof option.label === "string" ? option.label : undefined)}
          onClick={() => onChange(option.id)}
          style={itemWidth ? { width: itemWidth } : undefined}
          className={cn(
            "flex min-h-6 min-w-0 items-center justify-center rounded-md px-0.5 py-0.5 font-medium leading-none transition-colors",
            itemWidth ? "flex-none" : "flex-1",
            stack ? "min-h-9 flex-col gap-1 text-[9.5px]" : "gap-1 text-[10px]",
            value === option.id ? "bg-gold/15 text-gold shadow-[inset_0_0_0_1px_rgba(196,168,106,0.35)]" : "text-muted hover:text-cream"
          )}
        >
          {option.icon && <span className="inline-flex shrink-0 [&>svg]:h-3 [&>svg]:w-3">{option.icon}</span>}
          {option.label !== undefined && option.label !== null && <span className="truncate">{option.label}</span>}
        </button>
      ))}
    </div>
  );
}

export function Range({
  value,
  min,
  max,
  step = 1,
  onChange,
  format = (n) => String(n),
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="slim-range min-w-0 flex-1"
        style={{ ["--fill" as string]: `${Math.min(100, Math.max(0, fill))}%` }}
      />
      <span className="w-10 shrink-0 text-right text-[10px] tabular-nums text-muted">{format(value)}</span>
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A colour: a swatch that opens the system picker, the hex value to type, and quick picks. */
export function ColorField({ value, onChange, swatches: offered = [], allowClear, clearLabel = "Default" }: { value: string | null; onChange: (value: string | null) => void; swatches?: string[]; allowClear?: boolean; clearLabel?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value ?? "";
  // Each colour once: a theme's background is often plain white, and its titles and accent can match.
  const swatches = [...new Map(offered.map((swatch) => [swatch.toUpperCase(), swatch])).values()];
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <label className="relative h-7 w-7 shrink-0 cursor-pointer overflow-hidden rounded-md border border-white/15" style={{ background: value ?? "transparent" }}>
          {!value && <span className="absolute inset-0 bg-[linear-gradient(135deg,transparent_45%,rgba(220,60,60,0.7)_47%,rgba(220,60,60,0.7)_53%,transparent_55%)]" />}
          <input
            type="color"
            value={value && HEX.test(value) ? value : "#000000"}
            onChange={(event) => onChange(event.target.value.toUpperCase())}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
        <input
          type="text"
          value={shown}
          placeholder={allowClear ? clearLabel : "#000000"}
          spellCheck={false}
          onChange={(event) => {
            const text = event.target.value.trim();
            setDraft(text);
            if (HEX.test(text)) onChange(text.toUpperCase());
          }}
          onBlur={() => setDraft(null)}
          className="h-7 min-w-0 flex-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 font-mono text-[11px] uppercase text-cream outline-none focus:border-gold/40"
        />
        {allowClear && value && (
          <button type="button" onClick={() => onChange(null)} className="shrink-0 text-[11px] text-faint hover:text-cream">
            Reset
          </button>
        )}
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {swatches.map((swatch) => (
            <button
              key={swatch}
              type="button"
              title={swatch}
              onClick={() => onChange(swatch)}
              className={cn("h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-110", value?.toUpperCase() === swatch.toUpperCase() && "ring-2 ring-gold/70 ring-offset-1 ring-offset-surface-raised")}
              style={{ background: swatch }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-gold" : "bg-white/15")}
    >
      <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
    </button>
  );
}

export function TextInput({ value, onChange, placeholder, type = "text", prefix }: { value: string; onChange: (value: string) => void; placeholder?: string; type?: string; prefix?: ReactNode }) {
  return (
    <div className="flex h-7 items-center rounded-md border border-white/[0.08] bg-white/[0.03] focus-within:border-gold/40">
      {prefix && <span className="pl-2 text-[12px] text-faint">{prefix}</span>}
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent px-2 text-[11.5px] text-cream outline-none placeholder:text-faint"
      />
    </div>
  );
}

/**
 * A number to type, for the "Custom" choice of a preset group. What is typed
 * is kept as typed while the field has focus (so "1" on the way to "1200"
 * isn't snapped to the minimum) and is applied as soon as it is in range, and
 * pulled back into range on blur.
 */
export function NumberInput({
  value,
  min,
  max,
  onChange,
  suffix,
  label,
  units,
  unit,
  onUnitChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  suffix?: string;
  label: string;
  /** Units to choose from, e.g. ["px", "vw"]; the chosen one is `unit`. Replaces `suffix`. */
  units?: { id: string; title: string }[];
  unit?: string;
  onUnitChange?: (unit: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="flex h-7 min-w-0 flex-1 items-center rounded-md border border-white/[0.08] bg-white/[0.03] focus-within:border-gold/40">
      <input
        type="number"
        inputMode="numeric"
        aria-label={label}
        min={min}
        max={max}
        value={draft ?? String(Math.round(value * 100) / 100)}
        onChange={(event) => {
          setDraft(event.target.value);
          const n = Number(event.target.value);
          if (event.target.value !== "" && Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => {
          const n = Number(draft);
          if (draft !== null && draft !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
          setDraft(null);
        }}
        className="h-full min-w-0 flex-1 bg-transparent px-2 text-[11.5px] tabular-nums text-cream outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      {units && onUnitChange ? (
        <div className="mr-0.5 flex shrink-0 gap-0.5 rounded-md bg-white/[0.04] p-0.5" role="radiogroup" aria-label="Unit">
          {units.map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={unit === option.id}
              title={option.title}
              onClick={() => onUnitChange(option.id)}
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-medium leading-none transition-colors",
                unit === option.id ? "bg-gold/20 text-gold" : "text-faint hover:text-cream"
              )}
            >
              {option.id}
            </button>
          ))}
        </div>
      ) : (
        suffix && <span className="pr-2 text-[10.5px] text-faint">{suffix}</span>
      )}
    </div>
  );
}

export function TextArea({ value, onChange, placeholder, rows = 3 }: { value: string; onChange: (value: string) => void; placeholder?: string; rows?: number }) {
  return (
    <textarea
      value={value}
      rows={rows}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      className="w-full resize-y rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11.5px] leading-relaxed text-cream outline-none placeholder:text-faint focus:border-gold/40"
    />
  );
}

/**
 * A dropdown drawn in the app's own style, each choice with its icon, so it reads at a glance
 * (a browser's own list can't show icons). Closes on a pick, a click outside or Escape;
 * arrow keys move through the list while it's open.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  /** Read out for the button, e.g. "Button type". */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismissable(root, open, close);
  const current = options.find((option) => option.id === value) ?? options[0];

  function openList() {
    setActive(Math.max(0, options.findIndex((option) => option.id === value)));
    setOpen(true);
  }

  return (
    <div ref={root} className="relative w-full">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label ? `${label}: ${current?.label}` : current?.label}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            openList();
            return;
          }
          if (!open) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const by = event.key === "ArrowDown" ? 1 : -1;
            setActive((index) => (index + by + options.length) % options.length);
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onChange(options[active].id);
            close();
          }
        }}
        className={cn(
          "flex h-7 w-full items-center gap-1.5 rounded-md border bg-surface-raised px-2 text-left text-[11.5px] text-cream outline-none transition-colors",
          open ? "border-gold/50" : "border-white/[0.08] hover:border-gold/30 focus-visible:border-gold/40"
        )}
      >
        {current?.icon && <span className="inline-flex shrink-0 text-gold [&>svg]:h-3.5 [&>svg]:w-3.5">{current.icon}</span>}
        <span className="min-w-0 flex-1 truncate">{current?.label}</span>
        <ChevronDown size={13} className={cn("shrink-0 text-faint transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul role="listbox" className="absolute right-0 top-full z-30 mt-1 min-w-full overflow-hidden rounded-lg border border-white/[0.1] bg-surface-raised py-1 shadow-xl">
          {options.map((option, index) => {
            const selected = option.id === value;
            return (
              <li key={option.id} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => {
                    onChange(option.id);
                    close();
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 whitespace-nowrap px-2.5 py-1.5 text-left text-[12px] transition-colors",
                    index === active ? "bg-white/[0.06]" : "",
                    selected ? "font-medium text-gold" : "text-cream"
                  )}
                >
                  {option.icon && <span className={cn("inline-flex shrink-0 [&>svg]:h-3.5 [&>svg]:w-3.5", selected ? "text-gold" : "text-muted")}>{option.icon}</span>}
                  <span className="flex-1">{option.label}</span>
                  {selected && <Check size={12} className="shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One button size for every fixed-size choice group, the same on every device. */
export const LAYOUT_ITEM = "3rem";

/** Two equal halves in the drawer (tablets, larger phones); one column on a small phone and in the slim desktop panel. */
export const HALVES = "grid items-start gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1";
