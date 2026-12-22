"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";

/** Pick several: type to search, tick in the list, and what's ticked shows as chips. */
export function ChipPicker({
  options,
  picked,
  onChange,
  placeholder,
}: {
  options: { id: string; label: string; hint?: string }[];
  picked: string[];
  onChange: (ids: string[]) => void;
  placeholder: string;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // A ticked one lives in the chips, so the list only offers what is left.
  const shown = options.filter((option) => !picked.includes(option.id) && `${option.label} ${option.hint ?? ""}`.toLowerCase().includes(needle));
  const chosen = options.filter((option) => picked.includes(option.id));
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id]);

  return (
    // Fills the height it is given; only the list and the chips scroll.
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-white/10 bg-surface-raised focus-within:border-gold/50">
      <div className="flex items-center gap-2 border-b border-white/10 px-2.5 py-1.5">
        <Search size={13} className="shrink-0 text-faint" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="min-w-0 flex-1 bg-transparent py-0.5 text-sm text-cream outline-none placeholder:text-faint"
        />
        <span className="flex shrink-0 gap-3 text-[11px] font-semibold text-gold">
          <button type="button" onClick={() => onChange(options.map((option) => option.id))} disabled={chosen.length === options.length} className="disabled:opacity-40">
            Select all
          </button>
          <button type="button" onClick={() => onChange([])} disabled={chosen.length === 0} className="disabled:opacity-40">
            Clear all
          </button>
        </span>
      </div>
      {chosen.length > 0 && (
        <div className="flex max-h-16 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto border-b border-white/10 px-2.5 py-1.5">
          {chosen.map((option) => (
            <span key={option.id} className="flex items-center gap-1 rounded-full border border-gold/40 bg-gold/15 py-0.5 pl-2.5 pr-1 text-xs text-gold">
              {option.label}
              <button type="button" onClick={() => toggle(option.id)} aria-label={`Remove ${option.label}`} className="rounded-full p-0.5 hover:bg-gold/20">
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {shown.length === 0 && <p className="px-3 py-1.5 text-xs text-faint">{needle ? "No matches." : "Nothing left to pick."}</p>}
        {shown.map((option) => (
          <label key={option.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 hover:bg-white/[0.06]">
            <input type="checkbox" checked={false} onChange={() => toggle(option.id)} className="accent-[#a07828]" />
            <span className="max-w-[60%] shrink-0 truncate text-xs text-cream">{option.label}</span>
            {option.hint && <span title={option.hint} className="min-w-0 flex-1 truncate text-right text-[11px] text-faint">{option.hint}</span>}
          </label>
        ))}
      </div>
    </div>
  );
}
