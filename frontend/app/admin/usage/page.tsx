"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { animate } from "framer-motion";
import { ArrowDownWideNarrow, Building2, Calendar, Cpu, Download, Loader2, RefreshCw, RotateCcw, Search, Wand2 } from "lucide-react";
import { ErrorBanner } from "@/components/admin/ErrorBanner";
import { FILTER_FIELD, FilterChecklist } from "@/components/admin/TableFilterBar";
import { Select } from "@/components/ui/Select";
import { useConsoleLoad } from "@/components/admin/useConsoleLoad";
import { rupees, UsageCharts } from "@/components/admin/UsageCharts";
import { fetchUsage, type UsagePerson, type UsageReport, type UsageTotals } from "@/lib/api";
import { TOOL_LABELS } from "@/lib/nav";
import { cn } from "@/lib/utils";

const FIELDS = ["runs", "inputs", "images", "videos", "coins", "providerUsd", "unpricedCoins"] as const;
const count = (value: number) => Math.round(value).toLocaleString();
const NUM = "px-3 py-2 text-right text-[13px] tabular-nums whitespace-nowrap";
const FIELD = cn(FILTER_FIELD, "h-8 border-black/10 bg-white text-[12px]");
const TRIGGER = cn(FIELD, "shrink-0 cursor-pointer");
const BUTTON = cn(FIELD, "flex shrink-0 cursor-pointer items-center gap-1.5 hover:bg-black/[0.03] disabled:cursor-default disabled:opacity-40");

/** One colour per kind of number, the same on its card, its heading and its figures. */
const COLUMNS = [
  { label: "Runs", tone: "" },
  { label: "Inputs", tone: "text-sky-800" },
  { label: "Images", tone: "text-emerald-800" },
  { label: "Videos", tone: "text-violet-800" },
  { label: "Sparkle coins", tone: "text-amber-800" },
  { label: "Coins in $", tone: "text-amber-800" },
  { label: "AI cost $", tone: "text-rose-800" },
];
/** Below lg the page is one scroll area, wider than the screen: this holds a block to the screen while the table slides sideways. */
const PINNED = "max-lg:sticky max-lg:left-0 max-lg:w-[100cqw]";
const HEADINGS = COLUMNS.map((column) => column.label);
const dollars = (value: number) => `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The number cells every row of the table ends in: a person, one of their tools, the total. */
function Numbers({ row, rate, share }: { row: UsageTotals; /** Rupees to the dollar. */ rate: number; /** This row's part of all the coins shown, 0 to 1. */ share?: number }) {
  const values = [row.runs, row.inputs, row.images, row.videos, row.coins, row.coins / 100, row.providerUsd];
  return (
    <>
      {values.map((value, i) => (
        <td
          key={COLUMNS[i].label}
          className={cn(NUM, value ? COLUMNS[i].tone : "text-faint/50")}
          title={i === 6 && row.unpricedCoins ? `${count(row.unpricedCoins)} coins have no provider rate, so are left out` : undefined}
        >
          {i >= 5 ? dollars(value) : count(value)}
          {i === 6 && row.unpricedCoins > 0 && <span className="text-rose-500"> *</span>}
          {i >= 5 && <span className="block text-[11px] font-normal opacity-75">{rupees(value, rate)}</span>}
          {i === 4 && share !== undefined && (
            <span className="mt-1 ml-auto block h-1 w-20 overflow-hidden rounded-full bg-amber-900/10">
              <span className="ml-auto block h-full rounded-full bg-amber-500" style={{ width: `${share * 100}%` }} />
            </span>
          )}
        </td>
      ))}
    </>
  );
}

function Stat({ label, value, note, inr, tone, loading }: { label: string; value: string; note: string; /** The card's price in rupees. */ inr?: string; tone: string; loading: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-lg border px-2.5 py-1.5 lg:rounded-xl lg:px-4 lg:py-2.5", tone)}>
      <p className="truncate text-[9px] font-semibold uppercase tracking-wider opacity-70 lg:text-[10px]">{label}</p>
      {loading ? (
        <>
          <Skeleton className="my-1 h-5 w-28" />
          <Skeleton className="h-3 w-36" />
        </>
      ) : (
        <>
          <p className="text-[16px] font-semibold leading-tight tabular-nums lg:text-[20px]">{value}</p>
          <p className="flex flex-wrap justify-between gap-x-1.5 text-[10px] opacity-70 lg:text-[11px]">
            <span>{note}</span>
            {inr && <span className="ml-auto tabular-nums">{inr}</span>}
          </p>
        </>
      )}
    </div>
  );
}

/** A grey bar where a figure or a name is still on its way. */
const Skeleton = ({ className }: { className: string }) => <span aria-hidden className={cn("block animate-pulse rounded bg-black/[0.08]", className)} />;

/** 0 to 1 over a moment, again for every new report: what the figures count up by. */
function useCountUp(report: UsageReport | null) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (!report) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const run = animate(0, 1, { duration: still ? 0 : 0.9, ease: "easeOut", onUpdate: setProgress });
    return () => run.stop();
  }, [report]);
  return progress;
}

/** A person's rows, those of one tool together, the tool that cost the most first. */
function byTool(rows: UsagePerson["breakdown"]) {
  const tools = new Map<string, UsagePerson["breakdown"]>();
  for (const row of rows) tools.set(row.tool, [...(tools.get(row.tool) ?? []), row]);
  return [...tools];
}

/** Today, or `back` days or whole months before it, as the date boxes write it. */
const day = (date: Date) => date.toLocaleDateString("en-CA");
const PERIODS = [
  { label: "All time", range: () => ({ from: "", to: "" }) },
  { label: "Today", range: () => ({ from: day(new Date()), to: day(new Date()) }) },
  { label: "7 days", range: () => ({ from: day(new Date(Date.now() - 6 * 86_400_000)), to: day(new Date()) }) },
  { label: "This month", range: () => ({ from: day(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: day(new Date()) }) },
  {
    label: "Last month",
    range: () => ({
      from: day(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)),
      to: day(new Date(new Date().getFullYear(), new Date().getMonth(), 0)),
    }),
  },
];

const SORTS = [
  { field: "coins", label: "Most coins" },
  { field: "images", label: "Most images" },
  { field: "runs", label: "Most runs" },
  { field: "providerUsd", label: "Highest AI cost" },
  { field: "videos", label: "Most videos" },
] as const;

const add = (rows: UsageTotals[]) =>
  Object.fromEntries(FIELDS.map((field) => [field, rows.reduce((sum, row) => sum + row[field], 0)])) as UsageTotals;

const FORMATS = [
  { value: "xlsx", label: "Excel (.xlsx)" },
  { value: "csv", label: "CSV (.csv)" },
  { value: "pdf", label: "PDF (print)" },
];

/** One file of these people's rows as filtered, with a total: a sheet, plain text, or a page to save as PDF. */
async function download(format: string, people: UsagePerson[], period: string) {
  const name = people.length === 1 ? people[0].name : "everyone";
  const file = `sparkle-usage-${name}`.replace(/[^\w-]+/g, "-").toLowerCase();
  const header = ["Name", "Email", "Organization", "Tool", "Model", ...HEADINGS, "Coins with no AI rate"];
  const figures = (row: UsageTotals) => [row.runs, row.inputs, row.images, row.videos, row.coins, row.coins / 100, Number(row.providerUsd.toFixed(2)), row.unpricedCoins];
  const rows: (string | number)[][] = [
    header,
    ...people.flatMap((person) =>
      person.breakdown.map((row) => [person.name, person.email, person.organization, TOOL_LABELS[row.tool] ?? row.tool, row.label, ...figures(row)])
    ),
    ["Total", "", "", "", "", ...figures(add(people))],
  ];

  if (format === "xlsx") {
    const XLSX = await import("xlsx");
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Usage");
    XLSX.writeFile(book, `${file}.xlsx`);
  } else if (format === "csv") {
    // Quoted, and a leading = + - @ defused so a name can't run as a spreadsheet formula.
    const cell = (value: string | number) => `"${String(value).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
    const url = URL.createObjectURL(new Blob([rows.map((line) => line.map(cell).join(",")).join("\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${file}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  } else {
    // The browser's own "Save as PDF". Built with textContent, so no name is read as markup.
    const page = window.open("", "_blank");
    if (!page) return;
    const { document: doc } = page;
    doc.title = file;
    const style = doc.createElement("style");
    style.textContent = "@page{size:landscape;margin:10mm}body{font:11px sans-serif}table{width:100%;border-collapse:collapse}td{border:1px solid #ccc;padding:3px 5px}tr:first-child,tr:last-child{font-weight:700;background:#f2ead9}";
    doc.head.append(style);
    const title = doc.createElement("h3");
    title.textContent = `Sparkle usage · ${name} · ${period}`;
    const table = doc.createElement("table");
    for (const line of rows) {
      const tr = table.insertRow();
      for (const value of line) tr.insertCell().textContent = typeof value === "number" ? value.toLocaleString() : value;
    }
    doc.body.append(title, table);
    page.print();
  }
}

export default function UsagePage() {
  const [filters, setFilters] = useState({ from: "", to: "", organizationId: "" });
  const [report, setReport] = useState<UsageReport | null>(null);
  const [search, setSearch] = useState("");
  /** On a phone the search box waits behind a button. */
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // Narrowed here rather than asked for again: every row is already on the page.
  const [tools, setTools] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  /** "Custom dates" picked, so the two date boxes show. */
  const [custom, setCustom] = useState(false);
  const [sort, setSort] = useState<(typeof SORTS)[number]["field"]>("coins");

  const change = (patch: Partial<typeof filters>) => {
    setError("");
    setFilters({ ...filters, ...patch });
  };

  const request = useCallback(() => fetchUsage(filters), [filters]);
  const { loading, error, setError } = useConsoleLoad(request, (result) => {
    if (result.status !== "success" || !result.people) return result.message || "Could not load usage";
    setReport(result as UsageReport);
  });

  const needle = search.trim().toLowerCase();
  const everyRow = (report?.people ?? []).flatMap((person) => person.breakdown);
  const toolOptions = [...new Set(everyRow.map((row) => row.tool))]
    .map((id) => ({ value: id, label: TOOL_LABELS[id] ?? id }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const modelOptions = [...new Set(everyRow.filter((row) => !tools.length || tools.includes(row.tool)).map((row) => row.label))]
    .sort()
    .map((label) => ({ value: label, label }));
  const period = custom ? "Custom dates" : (PERIODS.find(({ range }) => range().from === filters.from && range().to === filters.to)?.label ?? "Custom dates");
  const people = (report?.people ?? [])
    .filter((person) => !needle || `${person.name} ${person.email}`.toLowerCase().includes(needle))
    .map((person) => {
      if (!tools.length && !models.length) return person;
      const wanted = (row: { tool: string; label: string }) => (!tools.length || tools.includes(row.tool)) && (!models.length || models.includes(row.label));
      const breakdown = person.breakdown.filter(wanted);
      return { ...person, ...add(breakdown), breakdown, days: person.days.filter(wanted) };
    })
    .filter((person) => person.breakdown.length)
    .sort((a, b) => b[sort] - a[sort] || b.runs - a.runs);
  const total = add(people);
  const narrowed = Boolean(search || tools.length || models.length || filters.from || filters.to || filters.organizationId);

  function clear() {
    setSearch("");
    setTools([]);
    setModels([]);
    setCustom(false);
    change({ from: "", to: "", organizationId: "" });
  }

  const dates = filters.from || filters.to ? `${filters.from || "start"} to ${filters.to || "today"}` : "All time";
  const progress = useCountUp(report);
  const first = loading && !report;
  /** The row as far as it has counted up. */
  const counted = <T extends UsageTotals>(row: T): T => ({ ...row, ...Object.fromEntries(FIELDS.map((field) => [field, row[field] * progress])) });
  const shown = counted(total);
  const rate = report?.usdToInr ?? 0;
  const topCoins = Math.max(1, ...people.map((person) => person.coins));
  const head = "bg-surface-float px-3 py-2 text-[10px] font-semibold uppercase tracking-wider";

  return (
    // Large screens: cards and filters stay put and only the table scrolls. Smaller ones: the page scrolls
    // until the table's headings reach the top and stick, then its rows go on scrolling under them.
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-4 max-lg:block max-lg:overflow-auto max-lg:p-0 max-lg:[container-type:inline-size] lg:px-8">
      <div className={cn(PINNED, "grid shrink-0 grid-cols-2 gap-1.5 max-lg:p-2 sm:grid-cols-4 lg:gap-2")}>
        <Stat loading={first} label="Images made" value={count(shown.images)} note={`${count(shown.videos)} videos · ${count(shown.inputs)} inputs`} tone="border-emerald-700/20 bg-emerald-50 text-emerald-900" />
        <Stat loading={first} label="Runs" value={count(shown.runs)} note={`by ${people.length} people`} tone="border-sky-700/20 bg-sky-50 text-sky-900" />
        <Stat loading={first} label="Sparkle coins used" value={count(shown.coins)} note={`worth ${dollars(shown.coins / 100)}`} inr={rupees(shown.coins / 100, rate)} tone="border-amber-700/25 bg-amber-50 text-amber-900" />
        <Stat loading={first}
          label="AI cost (estimate)"
          value={dollars(shown.providerUsd)}
          note={total.unpricedCoins ? `* ${Math.round((100 * total.unpricedCoins) / shown.coins)}% not priced` : "all coins priced"}
          inr={rupees(shown.providerUsd, rate)}
          tone="border-rose-700/20 bg-rose-50 text-rose-900"
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col border-black/10 bg-white max-lg:w-max max-lg:min-w-full max-lg:border-t lg:overflow-hidden lg:rounded-xl lg:border lg:shadow-sm">
      <div className={cn(PINNED, "flex shrink-0 flex-wrap items-center gap-1.5 border-b border-black/10 p-2")}>
        <button
          onClick={() => {
            // Shown first, so the tap itself can open the keyboard.
            flushSync(() => setSearchOpen(!searchOpen));
            searchBox.current?.focus();
          }}
          aria-expanded={searchOpen}
          aria-label="Search people"
          className={cn(BUTTON, "w-8 justify-center px-0 sm:hidden", (searchOpen || search) && "border-gold/60! text-gold!")}
        >
          <Search size={13} />
        </button>
        <div className={cn("relative w-full max-sm:order-last sm:w-56", !searchOpen && "max-sm:hidden")}>
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input ref={searchBox} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or email" aria-label="Search people" className={cn(FIELD, "w-full pl-8")} />
        </div>
        <Select
          value={filters.organizationId}
          onChange={(organizationId) => change({ organizationId })}
          ariaLabel="Organization"
          icon={<Building2 size={13} />}
          options={[{ value: "", label: "All organizations" }, ...(report?.organizations ?? []).map((org) => ({ value: org.id, label: org.name }))]}
          className={TRIGGER}
        />
        <FilterChecklist
          label="Tool"
          emptyLabel="Tool"
          icon={<Wand2 size={13} />}
          values={tools}
          onChange={(next) => {
            setTools(next);
            setModels([]);
          }}
          options={toolOptions}
        />
        <FilterChecklist label="Model" emptyLabel="Model" icon={<Cpu size={13} />} values={models} onChange={setModels} options={modelOptions} />
        <Select
          value={period}
          onChange={(label) => {
            const found = PERIODS.find((entry) => entry.label === label);
            setCustom(!found);
            if (found) change(found.range());
          }}
          ariaLabel="Date"
          icon={<Calendar size={13} />}
          options={[...PERIODS.map(({ label }) => label), "Custom dates"].map((label) => ({ value: label, label }))}
          className={TRIGGER}
        />
        {period === "Custom dates" &&
          (["from", "to"] as const).map((key) => (
            <input key={key} type="date" value={filters[key]} onChange={(e) => change({ [key]: e.target.value })} aria-label={key === "from" ? "From date" : "To date"} className={FIELD} />
          ))}
        <Select
          value={sort}
          onChange={(next) => setSort(next as typeof sort)}
          ariaLabel="Sort by"
          icon={<ArrowDownWideNarrow size={13} />}
          options={SORTS.map(({ field, label }) => ({ value: field, label }))}
          className={TRIGGER}
        />
        {loading && report && <Loader2 size={14} className="animate-spin text-faint max-sm:hidden" aria-label="Updating" />}

        <div className="ml-auto flex items-center gap-1.5">
          {/* One button on a phone: reset while something is filtered (it fetches again too), else refresh; its icon spins for the loader. */}
          <button onClick={clear} disabled={!narrowed} aria-label="Reset filters" title="Reset filters" className={cn(BUTTON, "w-8 justify-center px-0", !narrowed && "max-sm:hidden")}>
            <RotateCcw size={13} className={cn(loading && "max-sm:animate-spin max-sm:[animation-direction:reverse]")} />
          </button>
          <Select
            value="Download"
            onChange={(format) => download(format, people, dates)}
            ariaLabel="Download"
            icon={<Download size={13} />}
            options={FORMATS}
            disabled={!people.length}
            className={BUTTON}
          />
          {/* The same filters in a new object, which is what fetches again. */}
          <button onClick={() => change({})} aria-label="Refresh" title="Refresh" className={cn(BUTTON, "w-8 justify-center px-0", narrowed && "max-sm:hidden")}>
            <RefreshCw size={13} className={cn(loading && "max-sm:animate-spin")} />
          </button>
        </div>
      </div>

      {error && <div className={PINNED}><ErrorBanner message={error} className="m-2" /></div>}

        <div className="min-h-0 flex-1 lg:overflow-auto">
          {!first && people.length > 0 && <div className={PINNED}><UsageCharts people={people} rate={rate} /></div>}
          <table className="w-full min-w-[860px] border-separate border-spacing-0 text-cream [&_td]:border-b [&_td]:border-black/[0.07]">
            {/* The shadows cover the hairline of a row a phone's fractional pixels let past the stuck edges. */}
            <thead className="sticky top-0 z-10 max-lg:[&_th]:shadow-[0_-3px_0_var(--color-surface-float)]">
              <tr>
                <th colSpan={2} className={cn(head, "text-left text-muted")}>Person</th>
                {COLUMNS.map(({ label, tone }, i) => (
                  <th key={label} title={i >= 5 && rate ? `Rupees at ₹${rate} to $1` : undefined} className={cn(head, "text-right", tone || "text-muted")}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {first &&
                Array.from({ length: 8 }, (_, row) => (
                  <tr key={row}>
                    <td colSpan={2} className="px-3 py-2">
                      <Skeleton className="mb-1.5 h-3.5 w-32" />
                      <Skeleton className="h-2.5 w-48" />
                    </td>
                    {COLUMNS.map((column) => (
                      <td key={column.label} className="px-3 py-2">
                        <Skeleton className="ml-auto h-3.5 w-14" />
                      </td>
                    ))}
                  </tr>
                ))}
              {people.map((person, index) => {
                const open = openId === person.userId;
                return (
                  <Fragment key={person.userId}>
                    <tr className={open ? "bg-[#efe4d0]" : cn("hover:bg-[#f8f3ea]", index % 2 && "bg-black/[0.02]")}>
                      <td colSpan={2} className="px-3 py-1.5 text-[13px]">
                        <div className="flex items-center justify-between gap-2">
                        <button onClick={() => setOpenId(open ? null : person.userId)} aria-expanded={open} className="block text-left">
                          <span>
                            <span className="font-medium">{person.name}</span>
                            {person.removed && <span className="text-faint"> (removed)</span>}
                            <span className="block text-[11px] text-faint">{person.email} · {person.organization}</span>
                          </span>
                        </button>
                        <Select
                          value=""
                          onChange={(format) => download(format, [person], dates)}
                          ariaLabel={`Download ${person.name}'s usage`}
                          title={`Download ${person.name}'s usage`}
                          icon={<Download size={13} />}
                          options={FORMATS}
                          className={cn(BUTTON, "h-7")}
                        />
                        </div>
                      </td>
                      <Numbers row={counted(person)} rate={rate} share={(person.coins * progress) / topCoins} />
                    </tr>
                    {open &&
                      byTool(person.breakdown).map(([tool, rows]) =>
                        rows.map((row, i) => (
                          <tr key={`${tool}|${row.model}`} className="bg-[#fbf8f2]">
                            {i === 0 && (
                              <td rowSpan={rows.length} className="border-r border-r-black/[0.07] py-1.5 pr-3 pl-8 align-top text-[12px] font-medium whitespace-nowrap">
                                {TOOL_LABELS[tool] ?? tool}
                              </td>
                            )}
                            <td className="px-3 py-1.5 text-[12px] whitespace-nowrap text-muted">{row.label}</td>
                            <Numbers row={counted(row)} rate={rate} />
                          </tr>
                        ))
                      )}
                    {open && (
                      <tr aria-hidden>
                        <td colSpan={COLUMNS.length + 2} className="h-1.5 bg-surface-deep" />
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 max-lg:[&_td]:shadow-[0_3px_0_var(--color-surface-raised)]">
              <tr className="bg-surface-raised font-semibold [&_td]:border-t-2 [&_td]:border-t-cream/70">
                <td colSpan={2} className="px-3 py-2 text-[13px]">Total</td>
                {first ? (
                  <td colSpan={COLUMNS.length} className="px-3 py-2">
                    <Skeleton className="ml-auto h-3.5 w-1/2" />
                  </td>
                ) : (
                  <Numbers row={shown} rate={rate} />
                )}
              </tr>
            </tfoot>
          </table>
          {!first && !people.length && <p className="px-4 py-3 text-[12px] text-muted">Nothing for these filters.</p>}
        </div>
      </div>
    </div>
  );
}
