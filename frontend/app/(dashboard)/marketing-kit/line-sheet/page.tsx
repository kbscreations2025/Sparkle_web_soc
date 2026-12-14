"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Download, FileDown, FileSpreadsheet, Loader2, Presentation, Upload } from "lucide-react";
import { HeaderAction } from "@/components/studio/AffinityWorkspace";
import { DeckEditor } from "@/components/studio/deck-editor/DeckEditor";
import { PrintDeck } from "@/components/studio/deck-editor/PrintDeck";
import { useAuth } from "@/lib/auth-context";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { usePageActions } from "@/lib/page-toolbar-context";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { exportDesignPptx } from "@/lib/exportAffinity";
import type { DeckDesign } from "@/lib/deckDesign";
import { buildLineSheetDesign, lineSheetPieces, parseLineSheet, type ParsedLineSheet, type PerPage } from "@/lib/lineSheet";
import { SlideView } from "@/components/studio/deck-editor/SlideView";

const PERMISSION = "tool.marketing_kit.run";

/** Page shapes, in px at 96 to the inch (A4 and Letter are the printed sizes). The first is the editor's own. */
const PAGE_SIZES = [
  { label: "16:9 Wide", w: 1280, h: 720 },
  { label: "4:3", w: 960, h: 720 },
  { label: "A4 Landscape", w: 1123, h: 794 },
  { label: "A4 Portrait", w: 794, h: 1123 },
  { label: "Letter Landscape", w: 1056, h: 816 },
  { label: "Letter Portrait", w: 816, h: 1056 },
  { label: "9:16 Tall", w: 720, h: 1280 },
  { label: "Square", w: 900, h: 900 },
];

/**
 * Line Sheet: an Excel price list in, the four-a-slide deck out. Generate
 * opens it in Collection Story's editor, where every card, photo and cell can
 * be moved or restyled before downloading. All of it runs in the browser (see
 * lib/lineSheet.ts) — no upload, no AI, no credits.
 */
export default function LineSheetPage() {
  const { user } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState<ParsedLineSheet | null>(null);
  const [status, setStatus] = useState<"idle" | "reading" | "exporting">("idle");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  /** Generate pressed: the page becomes the deck editor until Back. */
  const [generated, setGenerated] = useState(false);

  /*
   * The deck: laid out once from the rows, then the editor's. Edits are kept
   * in this tab (`edited`), so Back and Generate again return to them; a new
   * workbook starts a fresh layout.
   */
  /** What to keep: columns switched off (by field index) and how many products from the top (null = all). */
  const [off, setOff] = useState<Set<number>>(new Set());
  const [limit, setLimit] = useState<number | null>(null);
  /** The layout: cards a slide (0 = automatic), and how much of its space a photo fills. */
  const [perPage, setPerPage] = useState<PerPage>(0);
  const [photoScale, setPhotoScale] = useState(1);
  const [pageIdx, setPageIdx] = useState(0);
  const page = PAGE_SIZES[pageIdx];
  const [previewSlide, setPreviewSlide] = useState(0);
  const kept = useMemo<ParsedLineSheet | null>(() => {
    if (!sheet) return null;
    const fieldIdx = sheet.fields.map((_, i) => i).filter((i) => !off.has(i));
    return {
      ...sheet,
      fields: fieldIdx.map((i) => sheet.fields[i]),
      rows: sheet.rows.slice(0, limit ?? undefined).map((row) => ({
        ...row,
        values: fieldIdx.map((i) => row.values[i]),
        excel: { ...row.excel, values: fieldIdx.map((i) => row.excel.values[i]) },
      })),
    };
  }, [sheet, off, limit]);
  const pieces = useMemo(() => (kept ? lineSheetPieces(kept.rows) : []), [kept]);
  const built = useMemo(() => (kept ? buildLineSheetDesign(kept, { perPage, photoScale, page: pageIdx ? page : undefined }) : null), [kept, perPage, photoScale, pageIdx, page]);
  const [edited, setEdited] = useState<DeckDesign | null>(null);
  const latestDesign = useRef<DeckDesign | null>(null);
  const design = edited ?? built;

  /** The design being printed to PDF — what is in the editor right now. */
  const [printing, setPrinting] = useState<DeckDesign | null>(null);
  const endPrint = useCallback(() => setPrinting(null), []);

  /** A change of what to keep starts the layout afresh. */
  function keep(nextOff: Set<number>, nextLimit: number | null) {
    setOff(nextOff);
    setLimit(nextLimit);
    reset();
  }
  function reset() {
    setEdited(null);
    latestDesign.current = null;
  }

  async function downloadSample() {
    const XLSX = await import("xlsx");
    const sheetData = [
      ["Sr. No.", "Image", "Style No.", "Category", "Metal", "Dia Wt", "Selling Price"],
      [1, "", "RE-1001", "Ring", "14K Yellow", 0.33, 54],
      [2, "", "RE-1002", "Ring", "14K White", 0.5, 80],
    ];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheetData), "Line Sheet");
    XLSX.writeFile(book, "line-sheet-sample.xlsx");
  }

  async function download() {
    const current = latestDesign.current ?? design;
    if (!current) return;
    setStatus("exporting");
    setError("");
    try {
      await exportDesignPptx({ design: current, pieces, collectionName: fileName || "Line Sheet" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't build the PowerPoint.");
    } finally {
      setStatus("idle");
    }
  }

  // Back / Download in the top bar, as Collection Story has them — so they never print with the deck.
  usePageActions(
    generated && sheet ? (
      <div className="flex items-center gap-1.5" data-app-chrome>
        <HeaderAction onClick={() => setGenerated(false)} icon={ArrowLeft} label="Back" />
        <HeaderAction onClick={download} icon={FileDown} label="Download PPTX" busy={status === "exporting"} />
        <HeaderAction
          onClick={() => setPrinting(latestDesign.current ?? design)}
          icon={Download}
          label="Download PDF"
          busy={Boolean(printing)}
        />
      </div>
    ) : null
  );

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Marketing Kit" />;
  }

  async function read(file: File | undefined) {
    if (!file) return;
    if (!/\.xls[xm]$/i.test(file.name)) {
      setError("Please choose an Excel .xlsx or .xlsm file.");
      return;
    }
    setError("");
    setSheet(null);
    setStatus("reading");
    try {
      setSheet(await parseLineSheet(file));
      setOff(new Set());
      setLimit(null);
      setPreviewSlide(0);
      setGenerated(false);
      setEdited(null);
      latestDesign.current = null;
      setFileName(file.name.replace(/\.xls[xm]$/i, ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that workbook.");
    } finally {
      setStatus("idle");
    }
  }

  // From the layout itself: a sheet with many columns goes two cards a slide.
  const slides = built?.slides.length ?? 0;
  const photoCount = kept ? kept.rows.reduce((sum, row) => sum + row.images.length, 0) : 0;

  // Generated: Collection Story's editor takes the whole page, as it does there.
  if (generated && kept && design) {
    return (
      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
        {error && <p className="px-4 pt-3 text-xs text-red-500 md:px-8">{error}</p>}
        <DeckEditor key={kept.rows.length + fileName + kept.fields.join() + perPage + photoScale + pageIdx} initial={design} pieces={pieces} onSave={setEdited} latestRef={latestDesign} />
        {printing && <PrintDeck design={printing} pieces={pieces} onDone={endPrint} />}
      </div>
    );
  }

  const picker = (
    <input
      ref={input}
      type="file"
      accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      hidden
      onChange={(event) => {
        read(event.target.files?.[0]);
        event.target.value = "";
      }}
    />
  );
  const errorNote = error && (
    <p className="flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 text-xs text-red-500">
      <AlertTriangle size={14} className="shrink-0" />
      {error}
    </p>
  );
  const heading = "text-[11px] font-semibold uppercase tracking-wide text-muted";

  // Step 2: the workbook is read — set the layout on the left, see a slide of it on the right.
  if (sheet && kept && built) {
    const at = Math.min(previewSlide, slides - 1);
    return (
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        {picker}
        <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          {/* Controls */}
          <div className="space-y-5">
            <h1 className="text-base font-semibold text-cream">Set up the pages</h1>

            <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-surface-raised px-3.5 py-3">
              <FileSpreadsheet size={16} className="shrink-0 text-gold" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-cream">{fileName}.xlsx</p>
                <p className="text-[11px] text-faint">
                  {sheet.rows.length} products · {sheet.rows.reduce((sum, row) => sum + row.images.length, 0)} photos
                  {sheet.missingImages.length > 0 && <span className="text-amber-700"> · no photo for {sheet.missingImages.join(", ")}</span>}
                </p>
              </div>
              <button type="button" onClick={() => input.current?.click()} className="shrink-0 text-[11px] text-faint hover:text-gold">
                Replace
              </button>
            </div>

            <section className="space-y-2">
              <h2 className={heading}>Page shape</h2>
              <div className="flex flex-wrap gap-1.5">
                {PAGE_SIZES.map((option, index) => (
                  <button
                    key={option.label}
                    type="button"
                    onClick={() => {
                      setPageIdx(index);
                      setPreviewSlide(0);
                      reset();
                    }}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-xs transition-colors",
                      pageIdx === index ? "border-gold/40 bg-gold/15 font-semibold text-gold" : "border-white/15 text-muted hover:border-gold/30"
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h2 className={heading}>Items on one page</h2>
              <div className="flex flex-wrap gap-1.5">
                {([0, 1, 2, 3, 4, 6, 8, 9, 12] as PerPage[]).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setPerPage(n);
                      setPreviewSlide(0);
                      reset();
                    }}
                    className={cn(
                      "min-w-11 rounded-lg border px-3 py-1.5 text-xs transition-colors",
                      perPage === n ? "border-gold/40 bg-gold/15 font-semibold text-gold" : "border-white/15 text-muted hover:border-gold/30"
                    )}
                  >
                    {n || "Auto"}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h2 className={heading}>Photo size · {Math.round(photoScale * 100)}%</h2>
              <input
                type="range"
                min={50}
                max={100}
                step={5}
                value={photoScale * 100}
                onChange={(event) => {
                  setPhotoScale(Number(event.target.value) / 100);
                  reset();
                }}
                className="w-full accent-[#a07828]"
              />
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className={heading}>Columns</h2>
                <button
                  type="button"
                  onClick={() => keep(off.size ? new Set() : new Set(sheet.fields.map((_, i) => i)), limit)}
                  className="text-[11px] text-gold"
                >
                  {off.size ? "Select all" : "Clear all"}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center gap-2 rounded-lg border border-gold/30 bg-gold/[0.08] px-3 py-2 text-[12px] text-gold">
                  <input type="checkbox" checked disabled className="accent-[#a07828]" />
                  <span className="truncate">{sheet.idHeading}</span>
                </div>
                {sheet.fields.map((field, i) => (
                  <label
                    key={i}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[12px] transition-colors",
                      off.has(i) ? "border-white/15 text-faint" : "border-gold/30 bg-gold/[0.08] text-cream"
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={!off.has(i)}
                      onChange={() => {
                        const next = new Set(off);
                        if (!next.delete(i)) next.add(i);
                        keep(next, limit);
                      }}
                      className="accent-[#a07828]"
                    />
                    <span className="truncate">{field.replace(/\n/g, " ")}</span>
                  </label>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h2 className={heading}>Products</h2>
              <label className="flex items-center gap-2 text-[12px] text-cream">
                <input type="radio" name="count" checked={limit === null} onChange={() => keep(off, null)} className="accent-[#a07828]" />
                All {sheet.rows.length}
              </label>
              <label className="flex items-center gap-2 text-[12px] text-cream">
                <input
                  type="radio"
                  name="count"
                  checked={limit !== null}
                  onChange={() => keep(off, Math.min(10, sheet.rows.length))}
                  className="accent-[#a07828]"
                />
                Only the first
                <input
                  type="number"
                  min={1}
                  max={sheet.rows.length}
                  value={limit ?? ""}
                  onChange={(event) => {
                    const n = Math.floor(Number(event.target.value));
                    keep(off, n >= 1 ? Math.min(n, sheet.rows.length) : null);
                  }}
                  className="w-20 rounded-md border border-white/15 bg-transparent px-2 py-1 text-[12px] outline-none focus:border-gold/40"
                />
              </label>
            </section>

            {errorNote}
          </div>

          {/* One page, as it will be laid out */}
          <div className="space-y-3 lg:sticky lg:top-0 lg:self-start">
            <div className="flex items-center justify-between">
              <h2 className={heading}>Preview · page {at + 1} of {slides}</h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  disabled={at === 0}
                  onClick={() => setPreviewSlide(at - 1)}
                  className="rounded-md border border-white/15 px-2 py-1 text-xs text-muted disabled:opacity-30"
                >
                  ‹
                </button>
                <button
                  type="button"
                  disabled={at >= slides - 1}
                  onClick={() => setPreviewSlide(at + 1)}
                  className="rounded-md border border-white/15 px-2 py-1 text-xs text-muted disabled:opacity-30"
                >
                  ›
                </button>
              </div>
            </div>
            <div className="overflow-hidden rounded-lg border border-white/[0.08] shadow-sm" style={{ width: page.w * 0.45 }}>
              <SlideView slide={built.slides[at]} pieces={pieces} scale={0.45} page={pageIdx ? page : undefined} />
            </div>
            <p className="text-[11px] text-faint">
              {kept.rows.length} products · {slides} page{slides === 1 ? "" : "s"} · {kept.fields.length + 1} columns. Everything can still be moved
              in the editor.
            </p>
            <button
              type="button"
              onClick={() => setGenerated(true)}
              className="flex items-center gap-1.5 rounded-xl border border-gold/30 bg-gold/15 px-5 py-2.5 text-xs font-semibold text-gold transition-colors hover:bg-gold/25"
            >
              <Presentation size={14} />
              Generate
            </button>
          </div>
        </div>

        {/* The workbook as it was read — what the cards will carry. */}
        <div className="thin-scrollbar mx-auto mt-6 max-w-6xl overflow-x-auto rounded-lg border border-white/[0.08] bg-surface-raised">
          <table className="w-full min-w-[760px] border-collapse text-[11px] text-cream">
            <thead>
              <tr className="bg-white/[0.04] text-left text-[10px] font-semibold uppercase tracking-wide text-muted">
                {[...(kept.hasSerial ? ["Sr. No."] : []), "Image", kept.idHeading, ...kept.fields].map((column, index) => (
                  <th key={index} className="whitespace-pre-line border-b border-white/[0.08] px-2.5 py-2 align-bottom">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {kept.rows.map((row) => (
                <tr key={row.row} className="border-b border-white/[0.05] align-middle last:border-0">
                  {kept.hasSerial && <td className="px-2.5 py-1.5 text-faint">{row.excel.serial}</td>}
                  <td className="px-2.5 py-1.5">
                    <div className="flex h-14 items-center gap-1">
                      {row.images.length ? (
                        row.images.map((image, index) => (
                          <div key={index} className="flex h-14 w-20 items-center justify-center bg-white">
                            {/* eslint-disable-next-line @next/next/no-img-element -- a local data URI, not a remote image */}
                            <img src={image} alt="" className="max-h-full max-w-full object-contain" />
                          </div>
                        ))
                      ) : (
                        <div className="flex h-14 w-20 items-center justify-center bg-white">
                          <Upload size={14} className="text-faint" />
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 font-medium">{row.excel.id}</td>
                  {row.excel.values.map((value, index) => (
                    <td key={index} className="whitespace-pre-line px-2.5 py-1.5">
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Step 1: upload, with the sample to start from.
  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <h1 className="text-base font-semibold text-cream">Line Sheet</h1>
        {picker}
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            read(event.dataTransfer.files?.[0]);
          }}
          title="Any Excel .xlsx with photos in its rows — the columns are worked out for you"
          className={cn(
            "flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-dashed px-3.5 text-left transition-colors",
            dragging ? "border-gold/60 bg-gold/[0.08]" : "border-white/15 hover:border-gold/30 hover:bg-white/[0.03]"
          )}
        >
          {status === "reading" ? (
            <Loader2 size={16} className="shrink-0 animate-spin text-faint" />
          ) : (
            <FileSpreadsheet size={16} className="shrink-0 text-faint" />
          )}
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{status === "reading" ? "Reading…" : "Upload Excel"}</span>
        </button>
        <p className="px-1 text-[11px] text-faint">
          Only the <span className="font-medium text-cream">Style No.</span> and <span className="font-medium text-cream">Image</span> columns need
          to match the sample — every other column is used exactly as it is.{" "}
          <button type="button" onClick={downloadSample} className="font-medium text-gold underline underline-offset-2">
            Download sample Excel
          </button>
        </p>
        {errorNote}
      </div>
    </div>
  );
}
