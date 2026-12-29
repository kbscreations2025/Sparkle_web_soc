"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  Download,
  ExternalLink,
  Eye,
  Globe2,
  LayoutDashboard,
  Loader2,
  MessageCircle,
  MousePointerClick,
  Search,
  Users,
  ZoomIn,
} from "lucide-react";
import { Breadcrumbs } from "@/components/nav/Breadcrumbs";
import { fetchLookbookAnalytics, fetchVisitorTimeline, type LookbookAnalytics, type VisitorEvent } from "@/lib/api";
import { usePageActions, usePageToolbar } from "@/lib/page-toolbar-context";
import { cn, dimWhile } from "@/lib/utils";

const RANGES = [7, 30, 90, 365] as const;
type Range = (typeof RANGES)[number];

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "audience", label: "Audience", icon: Globe2 },
  { id: "engagement", label: "Engagement", icon: MousePointerClick },
  { id: "visitors", label: "Visitors", icon: Users },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** `days` is the period it answers. */
type Load = { state: "loading" } | { state: "ready"; days: Range; data: LookbookAnalytics } | { state: "failed"; days: Range; message: string };

/**
 * Who opened a published lookbook and what they did, for its owner, in four tabs:
 *   · Overview: the headline figures against the period before, a bar per day, what was tapped most.
 *   · Audience: who they are: new or returning, devices, systems, browsers, places, languages.
 *   · Engagement: what they did: taps by card, contact taps, the busiest hours and days.
 *   · Visitors: each one, with their address and device, searchable, filterable, exportable, and each
 *     one's own trail of taps.
 * Everything a browser reveals; names, emails and phone numbers are not among it, because a browser
 * never sends them. A page of its own (app/(dashboard)/live-lookbook/[id]/analytics).
 */
export function AnalyticsView({ id, title, publicUrl }: { id: string; title: string; publicUrl: string | null }) {
  const [days, setDays] = useState<Range>(30);
  const [tab, setTab] = useState<TabId>("overview");
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    let live = true;
    fetchLookbookAnalytics(id, days).then((result) => {
      if (!live) return;
      if (result.status === "success" && result.analytics) setLoad({ state: "ready", days, data: result.analytics });
      else setLoad({ state: "failed", days, message: result.message || "Couldn't load the analytics. Try again." });
    });
    return () => {
      live = false;
    };
  }, [id, days]);

  /** Another period was picked: the last one's figures stay, dimmed, until its own arrive. */
  const updating = load.state !== "loading" && load.days !== days;

  // The page's name lives in the app's main header: the trail runs on to Analytics and then this
  // lookbook's name, last, which also leads back to its builder. "Open page" and the period sit beside
  // the credits; below `lg` the header has no room for the period, so there it stays on the page.
  usePageToolbar(<Breadcrumbs extra={[{ label: "Analytics" }, { label: title, href: `/live-lookbook/${id}`, current: true }]} />);
  usePageActions(
    <>
      {publicUrl && (
        <a
          href={publicUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Open the live page"
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-surface-raised px-2.5 text-[11px] font-medium text-cream transition-colors hover:border-gold/40 md:h-8 md:px-3"
        >
          <ExternalLink size={13} className="text-gold" />
          <span className="hidden md:inline">Open page</span>
        </a>
      )}
      <RangeSwitch days={days} onChange={setDays} className="hidden lg:flex" />
    </>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-4 px-4 py-5 md:px-6">
        <h1 className="sr-only">{title}: analytics</h1>
        <RangeSwitch days={days} onChange={setDays} className="ml-auto flex w-fit lg:hidden" />

        <div role="tablist" aria-label="Analytics sections" className="flex gap-1 overflow-x-auto border-b border-white/[0.08]">
          {TABS.map(({ id: tabId, label, icon: Icon }) => (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={tab === tabId}
              onClick={() => setTab(tabId)}
              className={cn(
                "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[12.5px] font-medium transition-colors",
                tab === tabId ? "border-gold text-cream" : "border-transparent text-muted hover:text-cream"
              )}
            >
              <Icon size={13} /> {label}
              {tabId === "visitors" && load.state === "ready" && <span className="rounded-full bg-white/[0.07] px-1.5 text-[10px] tabular-nums text-faint">{load.data.totals.visitors}</span>}
            </button>
          ))}
        </div>

        {(load.state === "loading" || (load.state === "failed" && updating)) && (
          <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-muted">
            <Loader2 size={16} className="animate-spin" /> Loading…
          </div>
        )}
        {load.state === "failed" && !updating && <p className="py-24 text-center text-[13px] text-red-400">{load.message}</p>}
        {load.state === "ready" && (
          <div className={dimWhile(updating)} aria-busy={updating}>
            <Sections data={load.data} tab={tab} id={id} title={title} />
          </div>
        )}
      </div>
    </div>
  );
}

/** The period the figures cover, as a pill the height of the header's other controls. `className` sets where it shows. */
function RangeSwitch({ days, onChange, className }: { days: Range; onChange: (range: Range) => void; className: string }) {
  return (
    <div role="group" aria-label="Period" className={cn("h-8 shrink-0 items-center rounded-full border border-white/10 bg-surface-raised p-0.5", className)}>
      {RANGES.map((range) => (
        <button
          key={range}
          type="button"
          aria-pressed={days === range}
          onClick={() => onChange(range)}
          className={cn("h-full rounded-full px-2.5 text-[11px] font-medium transition-colors", days === range ? "bg-gold text-black" : "text-muted hover:text-cream")}
        >
          {range === 365 ? "1 year" : `${range} days`}
        </button>
      ))}
    </div>
  );
}

function Sections({ data, tab, id, title }: { data: LookbookAnalytics; tab: TabId; id: string; title: string }) {
  const { totals } = data;
  if (totals.visits === 0 && totals.clicks === 0 && totals.contacts === 0 && totals.zooms === 0) {
    return (
      <p className="mx-auto max-w-sm py-14 text-center text-[13px] leading-relaxed text-muted">
        Nothing yet in this time. Visits are counted once the page is published and someone opens its link.
      </p>
    );
  }
  if (tab === "audience") return <Audience data={data} />;
  if (tab === "engagement") return <Engagement data={data} />;
  if (tab === "visitors") return <Visitors data={data} id={id} title={title} />;
  return <Overview data={data} />;
}

/* ── Overview ───────────────────────────────────────────────────────── */

function Overview({ data }: { data: LookbookAnalytics }) {
  const { totals, previous } = data;
  const returning = data.returning;
  const fresh = returning === null ? null : Math.max(0, totals.visitors - returning);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <Stat icon={<Eye size={14} />} label="Visits" value={totals.visits} before={previous.visits} />
        <Stat icon={<Users size={14} />} label="People" value={totals.visitors} before={previous.visitors} hint="Different browsers" />
        <Stat icon={<MousePointerClick size={14} />} label="Taps" value={totals.clicks} before={previous.clicks} />
        <Stat icon={<ZoomIn size={14} />} label="Photos zoomed" value={totals.zooms} before={previous.zooms} />
        <Stat icon={<MessageCircle size={14} />} label="Contact taps" value={totals.contacts} before={previous.contacts} hint="WhatsApp, phone, email" />
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Fact label="Visits per person" value={totals.visitors ? (totals.visits / totals.visitors).toFixed(1) : "—"} />
        <Fact label="Taps per visit" value={totals.visits ? ((totals.clicks + totals.zooms + totals.contacts) / totals.visits).toFixed(1) : "—"} />
        <Fact label="Asked to contact" value={totals.visitors ? `${Math.round((Math.min(totals.contacts, totals.visitors) / totals.visitors) * 100)}%` : "—"} hint="Contact taps as a share of people" />
        <Fact label="Came back" value={returning === null || !totals.visitors ? "—" : `${Math.round((returning / totals.visitors) * 100)}%`} hint={fresh === null ? undefined : `${returning} returning, ${fresh} new`} />
      </div>

      <Bars data={data} />

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Most tapped">
          {data.topClicks.length === 0 ? (
            <Empty />
          ) : (
            <Rows rows={data.topClicks.map((row) => ({ name: row.label || row.card || "—", note: row.type === "contact" ? "Contact" : row.type === "zoom" ? "Zoom" : row.card, value: row.count }))} />
          )}
        </Panel>
        <Panel title="Came from">
          {data.referrers.length ? <Rows rows={data.referrers.map((row) => ({ name: row.name, value: row.visits }))} /> : <Empty note="Direct links show nothing" />}
        </Panel>
      </div>
    </div>
  );
}

/* ── Audience ───────────────────────────────────────────────────────── */

function Audience({ data }: { data: LookbookAnalytics }) {
  const list = (rows: { name: string; visits: number }[], note?: string) => (rows.length ? <Rows rows={rows.map((row) => ({ name: row.name, value: row.visits }))} /> : <Empty note={note} />);
  const returning = data.returning;
  const fresh = returning === null ? null : Math.max(0, data.totals.visitors - returning);
  return (
    <div className="space-y-4">
      {returning !== null && fresh !== null && (
        <Panel title="New and returning">
          <Split parts={[{ label: "New", value: fresh, tone: "bg-gold" }, { label: "Returning", value: returning, tone: "bg-emerald-500" }]} />
          <p className="pt-1.5 text-[11px] text-faint">Returning: opened this page before this period, from the same browser.</p>
        </Panel>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="Devices">{list(data.devices)}</Panel>
        <Panel title="Systems">{list(data.systems)}</Panel>
        <Panel title="Browsers">{list(data.browsers)}</Panel>
        <Panel title="Countries">{list(data.countries, "Shown when the host adds it")}</Panel>
        <Panel title="Cities">{list(data.cities, "Shown when the host adds it")}</Panel>
        <Panel title="Languages">{list(data.languages)}</Panel>
      </div>
    </div>
  );
}

/* ── Engagement ─────────────────────────────────────────────────────── */

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CARD_NAMES: Record<string, string> = { hero: "Hero", gallery: "Gallery", spotlight: "Spotlight", before_after: "Before / after", showcase: "Showcase", stories: "Stories", stack: "Stack", infinite: "Infinite gallery", orbit: "Orbit", passage: "Passage", reel: "Elastic reel", video: "Video", story: "Story", specs: "Specs", contact: "Contact", spacer: "Spacer" };

function Engagement({ data }: { data: LookbookAnalytics }) {
  const hours = data.byHour;
  const peakHour = hours.reduce((best, entry) => (entry.visits > best.visits ? entry : best), hours[0]);
  const peakDay = data.byWeekday.reduce((best, entry) => (entry.visits > best.visits ? entry : best), data.byWeekday[0]);
  const hourName = (at: number) => `${at % 12 === 0 ? 12 : at % 12}${at < 12 ? "am" : "pm"}`;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Taps by card">
          {data.byCard.length ? <Rows rows={data.byCard.map((row) => ({ name: CARD_NAMES[row.card] ?? row.card, value: row.count }))} /> : <Empty note="No taps yet" />}
        </Panel>
        <Panel title="Contact taps">
          {data.contactKinds.length ? <Rows rows={data.contactKinds.map((row) => ({ name: row.label, value: row.count }))} /> : <Empty note="Nobody has tapped a contact button yet" />}
        </Panel>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Busiest hours">
          <Columns entries={hours.map((entry) => ({ key: String(entry.at), value: entry.visits, label: entry.at % 6 === 0 ? hourName(entry.at) : "", title: `${hourName(entry.at)}: ${entry.visits}` }))} />
          {peakHour.visits > 0 && <p className="pt-1.5 text-[11px] text-faint">Busiest around {hourName(peakHour.at)}, in your time zone.</p>}
        </Panel>
        <Panel title="Busiest days">
          <Columns entries={data.byWeekday.map((entry) => ({ key: String(entry.at), value: entry.visits, label: WEEKDAYS[entry.at - 1], title: `${WEEKDAYS[entry.at - 1]}: ${entry.visits}` }))} />
          {peakDay.visits > 0 && <p className="pt-1.5 text-[11px] text-faint">Busiest on {WEEKDAYS[peakDay.at - 1]}s.</p>}
        </Panel>
      </div>
    </div>
  );
}

/* ── Visitors ───────────────────────────────────────────────────────── */

type Visitor = LookbookAnalytics["visitors"][number];
const FILTERS = [
  { id: "all", label: "Everyone", test: () => true },
  { id: "contacted", label: "Tapped contact", test: (visitor: Visitor) => visitor.contacts > 0 },
  { id: "returning", label: "Came back", test: (visitor: Visitor) => visitor.visits > 1 },
  { id: "tapped", label: "Tapped something", test: (visitor: Visitor) => visitor.clicks > 0 },
  { id: "mobile", label: "On a phone", test: (visitor: Visitor) => visitor.device === "Mobile" },
] as const;

/** A spreadsheet cell: quoted, and kept from being read as a formula if it starts like one. */
const cell = (value: string | number) => {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

function Visitors({ data, id, title }: { data: LookbookAnalytics; id: string; title: string }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => {
    const test = FILTERS.find((entry) => entry.id === filter)?.test ?? (() => true);
    const needle = query.trim().toLowerCase();
    return data.visitors.filter(
      (visitor) =>
        test(visitor) &&
        (!needle || [visitor.ip, visitor.city, visitor.country, visitor.device, visitor.os, visitor.browser, visitor.referrer, visitor.language].some((value) => value?.toLowerCase().includes(needle)))
    );
  }, [data.visitors, filter, query]);

  function exportCsv() {
    const head = ["First seen", "Last seen", "IP address", "Country", "City", "Device", "System", "Browser", "Language", "Came from", "Visits", "Taps", "Contact taps"];
    const lines = shown.map((visitor) =>
      [visitor.firstSeen, visitor.lastSeen, visitor.ip, visitor.country, visitor.city, visitor.device, visitor.os, visitor.browser, visitor.language, visitor.referrer || "Direct", visitor.visits, visitor.clicks, visitor.contacts].map(cell).join(",")
    );
    const url = URL.createObjectURL(new Blob([`﻿${[head.map(cell).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${title.replace(/[^\w-]+/g, "-").toLowerCase() || "lookbook"}-visitors.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Panel title={`Visitors (${shown.length}${shown.length !== data.visitors.length ? ` of ${data.visitors.length}` : ""}${data.visitors.length >= 300 ? "+" : ""})`}>
      <div className="flex flex-wrap items-center gap-2 pb-2.5">
        <label className="flex h-8 min-w-[12rem] flex-1 items-center gap-1.5 rounded-lg border border-white/[0.08] px-2.5 text-faint focus-within:border-gold/40">
          <Search size={13} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search an address, place, device…"
            aria-label="Search visitors"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-cream outline-none placeholder:text-faint"
          />
        </label>
        <button type="button" onClick={exportCsv} disabled={shown.length === 0} className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-2.5 text-[12px] font-medium text-cream hover:border-gold/40 disabled:opacity-40">
          <Download size={13} /> Export
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5 pb-2.5">
        {FILTERS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setFilter(entry.id)}
            className={cn("rounded-full border px-2.5 py-1 text-[11.5px] font-medium", filter === entry.id ? "border-gold bg-gold/15 text-gold" : "border-white/[0.08] text-muted hover:text-cream")}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <Empty note="No visitor matches" />
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-[11.5px]">
            <thead className="text-faint">
              <tr>
                {["Last seen", "IP address", "Place", "Device", "Visits", "Taps", "Came from"].map((head) => (
                  <th key={head} className="px-1 py-1 font-medium">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-cream">
              {shown.map((visitor) => (
                <Fragment key={visitor.id}>
                  <tr
                    className={cn("cursor-pointer border-t border-white/[0.06] hover:bg-white/[0.03]", open === visitor.id && "bg-white/[0.03]")}
                    onClick={() => setOpen(open === visitor.id ? null : visitor.id)}
                    aria-expanded={open === visitor.id}
                  >
                    <td className="whitespace-nowrap px-1 py-1.5">{new Date(visitor.lastSeen).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td>
                    <td className="px-1 py-1.5 font-mono text-[11px]">{visitor.ip || "—"}</td>
                    <td className="px-1 py-1.5">{[visitor.city, visitor.country].filter(Boolean).join(", ") || "—"}</td>
                    <td className="px-1 py-1.5">{[visitor.device, visitor.os, visitor.browser].filter(Boolean).join(" · ")}</td>
                    <td className="px-1 py-1.5 tabular-nums">{visitor.visits}</td>
                    <td className="px-1 py-1.5 tabular-nums">
                      {visitor.clicks}
                      {visitor.contacts > 0 && <span className="ml-1 text-emerald-500">({visitor.contacts} contact)</span>}
                    </td>
                    <td className="px-1 py-1.5">{visitor.referrer || "Direct"}</td>
                  </tr>
                  {open === visitor.id && (
                    <tr className="bg-white/[0.02]">
                      <td colSpan={7} className="px-3 py-2">
                        <Trail id={id} visitor={visitor} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="pt-2 text-[11px] leading-relaxed text-faint">
        A browser tells us its address and device, never a name, email or phone number. Addresses are personal data: mention it in your privacy notice. Events are removed after 400 days.
      </p>
    </Panel>
  );
}

const WHAT: Record<VisitorEvent["type"], string> = { view: "Opened the page", click: "Tapped", zoom: "Zoomed a photo", contact: "Tapped contact" };

/** One visitor's own trail, loaded when their row is opened. */
function Trail({ id, visitor }: { id: string; visitor: Visitor }) {
  const [events, setEvents] = useState<VisitorEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetchVisitorTimeline(id, visitor.id).then((result) => {
      if (!live) return;
      if (result.status === "success" && result.events) setEvents(result.events);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [id, visitor.id]);
  if (failed) return <p className="text-[11.5px] text-red-400">Couldn&apos;t load this visitor&apos;s trail.</p>;
  if (!events) return <p className="flex items-center gap-1.5 text-[11.5px] text-faint"><Loader2 size={12} className="animate-spin" /> Loading…</p>;
  return (
    <ol className="max-h-56 space-y-0.5 overflow-y-auto text-[11.5px]">
      {events.map((event, index) => (
        <li key={index} className="flex gap-3">
          <span className="w-28 shrink-0 tabular-nums text-faint">{new Date(event.createdAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit" })}</span>
          <span className={cn("text-cream", event.type === "contact" && "text-emerald-500")}>
            {WHAT[event.type]}
            {event.label && event.type !== "view" ? `: ${event.label}` : ""}
            {event.cardType && event.type !== "view" ? <span className="text-faint"> · {CARD_NAMES[event.cardType] ?? event.cardType}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

/* ── Pieces ─────────────────────────────────────────────────────────── */

/** Up or down against the period before: a percentage, "new" from nothing, nothing when both are zero. */
function Delta({ now, before }: { now: number; before: number }) {
  if (now === 0 && before === 0) return null;
  if (before === 0) return <span className="text-[10.5px] font-medium text-emerald-500">new</span>;
  const change = Math.round(((now - before) / before) * 100);
  if (change === 0) return <span className="text-[10.5px] text-faint">same</span>;
  const up = change > 0;
  return (
    <span className={cn("flex items-center text-[10.5px] font-medium tabular-nums", up ? "text-emerald-500" : "text-red-400")} title="Against the period before">
      {up ? <ArrowUp size={10} /> : <ArrowDown size={10} />}
      {Math.abs(change)}%
    </span>
  );
}

function Stat({ icon, label, value, before, hint }: { icon: ReactNode; label: string; value: number; before: number; hint?: string }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2.5" title={hint}>
      <p className="flex items-center gap-1.5 text-[11px] text-faint">
        {icon} {label}
      </p>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="text-[22px] font-semibold leading-none tabular-nums text-cream">{value.toLocaleString()}</span>
        <Delta now={value} before={before} />
      </p>
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-white/[0.06] px-3 py-2" title={hint}>
      <p className="text-[10.5px] text-faint">{label}</p>
      <p className="text-[15px] font-semibold tabular-nums text-cream">{value}</p>
    </div>
  );
}

/** One bar per day (the server sends every day, quiet ones as 0, so there are no gaps). */
function Bars({ data }: { data: LookbookAnalytics }) {
  const days = data.perDay;
  const max = Math.max(1, ...days.map((entry) => entry.visits));
  return (
    <Panel title="Visits per day">
      <div className="flex h-24 items-end gap-[3px]" role="img" aria-label="Visits per day">
        {days.map((entry) => (
          <div key={entry.day} title={`${entry.day}: ${entry.visits}`} className="flex h-full min-w-0 flex-1 items-end">
            <div className="w-full rounded-t-sm bg-gold/80" style={{ height: `${Math.max(entry.visits ? 4 : 1, (entry.visits / max) * 100)}%`, opacity: entry.visits ? 1 : 0.25 }} />
          </div>
        ))}
      </div>
      {data.days > 90 && <p className="pt-1 text-[11px] text-faint">The last 90 days are drawn; the figures above cover the whole year.</p>}
    </Panel>
  );
}

/** A row of columns with a label under some of them: the hours of the day, the days of the week. */
function Columns({ entries }: { entries: { key: string; value: number; label: string; title: string }[] }) {
  const max = Math.max(1, ...entries.map((entry) => entry.value));
  return (
    <div role="img" aria-label="Visits" className="flex h-28 items-end gap-[3px]">
      {entries.map((entry) => (
        <div key={entry.key} title={entry.title} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
          <div className="w-full flex-1 self-stretch">
            <div className="flex h-full items-end">
              <div className="w-full rounded-t-sm bg-gold/80" style={{ height: `${Math.max(entry.value ? 4 : 1, (entry.value / max) * 100)}%`, opacity: entry.value ? 1 : 0.25 }} />
            </div>
          </div>
          <span className="h-4 whitespace-nowrap text-[9.5px] leading-4 text-faint">{entry.label}</span>
        </div>
      ))}
    </div>
  );
}

/** One bar cut into parts, each with its name and number under it. */
function Split({ parts }: { parts: { label: string; value: number; tone: string }[] }) {
  const total = Math.max(1, parts.reduce((sum, part) => sum + part.value, 0));
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
        {parts.map((part) => (
          <div key={part.label} className={part.tone} style={{ width: `${(part.value / total) * 100}%` }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 pt-1.5 text-[12px]">
        {parts.map((part) => (
          <span key={part.label} className="flex items-center gap-1.5 text-muted">
            <span className={cn("h-2 w-2 rounded-full", part.tone)} /> {part.label} <span className="tabular-nums text-cream">{part.value.toLocaleString()}</span>
            <span className="tabular-nums text-faint">({Math.round((part.value / total) * 100)}%)</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
      <h3 className="pb-1.5 text-[11.5px] font-semibold text-cream">{title}</h3>
      {children}
    </section>
  );
}

/** A list of names with their numbers, each with a bar behind it as long as its share of the biggest. */
function Rows({ rows }: { rows: { name: string; note?: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div>
      {rows.map((row, index) => (
        <div key={`${row.name}-${index}`} className="relative flex items-baseline gap-2 border-t border-white/[0.05] py-1 text-[12px] first:border-t-0">
          <span aria-hidden className="absolute inset-y-0.5 left-0 rounded bg-gold/10" style={{ width: `${(row.value / max) * 100}%` }} />
          <span className="relative min-w-0 flex-1 truncate px-1 text-cream">{row.name}</span>
          {row.note && <span className="relative shrink-0 text-[10.5px] text-faint">{row.note}</span>}
          <span className="relative shrink-0 pr-1 tabular-nums text-muted">{row.value.toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}

function Empty({ note = "Nothing yet" }: { note?: string }) {
  return <p className="py-1 text-[11.5px] text-faint">{note}</p>;
}
