"use client";

import { useState } from "react";
import { BarChart3, ChevronDown } from "lucide-react";
import { type UsagePerson } from "@/lib/api";
import { TOOL_LABELS } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** One measure at a time, in the colour its column has in the table below. */
const MEASURES = [
  { field: "coins", label: "Sparkle coins", bar: "bg-amber-600" },
  { field: "images", label: "Images", bar: "bg-emerald-600" },
  { field: "videos", label: "Videos", bar: "bg-violet-600" },
  { field: "runs", label: "Runs", bar: "bg-sky-600" },
  { field: "providerUsd", label: "AI cost $", bar: "bg-rose-600" },
] as const;

/** Dollars at the server's rate, grouped the Indian way (₹7,98,083). */
export const rupees = (usd: number, rate: number) => `₹${Math.round(usd * rate).toLocaleString("en-IN")}`;

type Item = { name: string; value: number };

/** Rows added up under one name each, the biggest first. */
function totalBy<T>(rows: T[], name: (row: T) => string, value: (row: T) => number): Item[] {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(name(row), (sums.get(name(row)) ?? 0) + value(row));
  return [...sums].map(([key, value]) => ({ name: key, value })).filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
}

/** Every day from the first to the last, quiet ones as zero; by month once days get too thin to read. */
function timeline(days: Item[]): Item[] {
  if (!days.length) return [];
  const sorted = [...days].sort((a, b) => a.name.localeCompare(b.name));
  const values = new Map(sorted.map((item) => [item.name, item.value]));
  const filled: Item[] = [];
  const end = sorted[sorted.length - 1].name;
  for (let at = new Date(`${sorted[0].name}T00:00:00Z`); ; at.setUTCDate(at.getUTCDate() + 1)) {
    const name = at.toISOString().slice(0, 10);
    filled.push({ name, value: values.get(name) ?? 0 });
    if (name >= end) break;
  }
  if (filled.length <= 92) return filled;
  return totalBy(filled, (item) => item.name.slice(0, 7), (item) => item.value).sort((a, b) => a.name.localeCompare(b.name));
}

const dateLabel = (name: string) =>
  new Date(`${name.padEnd(10, "-01")}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: name.length > 7 ? "numeric" : undefined, month: "short", year: "numeric" });

/** The four boxes stand in one row, all this tall. */
const BOX = "flex h-44 min-w-0 flex-col rounded-lg border border-black/10 p-2";
const TITLE = "text-[10px] font-semibold uppercase tracking-wider text-muted";

function Bars({ title, items, bar, show }: { title: string; items: Item[]; bar: string; show: (value: number) => string }) {
  const top = Math.max(1, ...items.map((item) => item.value));
  return (
    <section className={BOX}>
      <h3 className={cn(TITLE, "mb-1")}>{title} · {items.length}</h3>
      <ul className="thin-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
        {items.map((item) => (
          <li key={item.name} className="relative flex justify-between gap-2 px-1.5 py-px text-[11.5px]" title={`${item.name}: ${show(item.value)}`}>
            <span aria-hidden className={cn("absolute inset-y-0 left-0 rounded opacity-25", bar)} style={{ width: `${(item.value / top) * 100}%` }} />
            <span className="relative truncate">{item.name}</span>
            <span className="relative shrink-0 tabular-nums">{show(item.value)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The closed-by-default "Analytics" bar over the table: the same filtered rows, drawn. */
export function UsageCharts({ people, rate }: { people: UsagePerson[]; /** Rupees to the dollar. */ rate: number }) {
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<(typeof MEASURES)[number]["field"]>("coins");
  const [hover, setHover] = useState<Item | null>(null);
  const measure = MEASURES.find((entry) => entry.field === field)!;
  const show = (value: number) => (field === "providerUsd" ? `$${value.toFixed(2)} · ${rupees(value, rate)}` : Math.round(value).toLocaleString());

  const rows = open ? people.flatMap((person) => person.breakdown) : [];
  const time = open ? timeline(totalBy(people.flatMap((person) => person.days), (row) => row.day, (row) => row[field])) : [];
  const peak = Math.max(1, ...time.map((item) => item.value));
  const monthly = time[0]?.name.length === 7;

  return (
    <div className="border-b border-black/10">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-2 bg-[#fbf8f2] px-3 py-2 text-left text-[13px] font-medium hover:bg-[#f8f3ea]">
        <BarChart3 size={14} />
        Analytics
        <span className="text-[11px] font-normal text-faint">charts for what is filtered</span>
        <ChevronDown size={14} className={cn("ml-auto transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-2 p-2">
          <div role="group" aria-label="Chart shows" className="flex flex-wrap gap-1">
            {MEASURES.map((entry) => (
              <button
                key={entry.field}
                onClick={() => setField(entry.field)}
                aria-pressed={field === entry.field}
                className={cn("cursor-pointer rounded-full border px-2.5 py-0.5 text-[11.5px]", field === entry.field ? "border-black/60 font-medium" : "border-black/10 text-muted hover:bg-black/[0.03]")}
              >
                {entry.label}
              </button>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <section className={BOX}>
              <div className="mb-1 flex flex-wrap justify-between gap-x-2">
                <h3 className={TITLE}>{measure.label} {monthly ? "by month" : "by day"}</h3>
                <p className="text-[11px] tabular-nums text-muted">
                  {hover ? `${dateLabel(hover.name)}: ${show(hover.value)}` : `highest ${show(time.length ? peak : 0)}`}
                </p>
              </div>
              {time.length ? (
                <>
                  <div className="flex min-h-0 flex-1 items-stretch gap-px border-b border-black/20" onMouseLeave={() => setHover(null)}>
                    {time.map((item) => (
                      <div key={item.name} onMouseEnter={() => setHover(item)} aria-label={`${dateLabel(item.name)}: ${show(item.value)}`} role="img" className="flex min-w-0 flex-1 items-end justify-center hover:bg-black/[0.04]">
                        <span className={cn("block w-full max-w-10 rounded-t", measure.bar)} style={{ height: item.value ? `max(2px, ${(item.value / peak) * 100}%)` : 0 }} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-0.5 flex justify-between text-[10px] text-faint">
                    <span>{dateLabel(time[0].name)}</span>
                    {time.length > 1 && <span>{dateLabel(time[time.length - 1].name)}</span>}
                  </div>
                </>
              ) : (
                <p className="text-[12px] text-muted">No {measure.label.toLowerCase()} for these filters.</p>
              )}
            </section>
            <Bars title="People" items={totalBy(people, (person) => person.name, (person) => person[field])} bar={measure.bar} show={show} />
            <Bars title="Tools" items={totalBy(rows, (row) => TOOL_LABELS[row.tool] ?? row.tool, (row) => row[field])} bar={measure.bar} show={show} />
            <Bars title="Models" items={totalBy(rows, (row) => row.label, (row) => row[field])} bar={measure.bar} show={show} />
          </div>
        </div>
      )}
    </div>
  );
}
