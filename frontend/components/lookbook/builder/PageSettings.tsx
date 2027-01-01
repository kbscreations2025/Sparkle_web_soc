"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { AlignCenter, AlignLeft, AlignRight, Blend, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, EyeOff, ImagePlus, Play, RefreshCw, Square, Sun, X } from "lucide-react";
import { FONT_LIST, fontOf } from "@/lib/lookbook/fonts";
import { LOOKS } from "@/lib/lookbook/looks";
import type { ResolvedTheme } from "@/lib/lookbook/theme";
import type { FontId, LookbookTheme, Preloader } from "@/lib/lookbook/types";
import { useDismissable } from "@/lib/useEscapeKey";
import { cn } from "@/lib/utils";
import { OPENING_WORDS } from "../Preloader";
import { ColorField, Field, HALVES, LAYOUT_ITEM, Range, Section, Segmented, TextArea, TextInput, Toggle, ToggleField } from "./controls";

type PageSettingsProps = {
  theme: LookbookTheme;
  resolved: ResolvedTheme;
  setTheme: (patch: Partial<LookbookTheme>, coalesce?: string) => void;
  pickLogo: () => void;
  /** Plays the opening over the preview. */
  playOpening: () => void;
};

/** The openings, each with a miniature of it halfway, and the settings that make it itself. */
const OPENINGS: { style: Preloader["style"]; label: string; hint: string; mark: ReactNode; with?: Partial<Preloader> }[] = [
  { style: "classic", label: "Classic", hint: "Lifts away in steps, from one side to the other", mark: <path d="M0 0H48V28H40V25H32V20H24V14H16V8H8V4H0Z" />, with: { steps: 10, from: "left", leaves: "up" } },
  { style: "counter", label: "Counter", hint: "Counts to 100 in the middle, over a loading bar", mark: <><path d="M0 0H48V28H0Z" /><text x="24" y="18" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">72%</text><path d="M6 23H34V24.2H6Z" fill="#fff" /></> },
  { style: "iris", label: "Iris", hint: "A circle opens from the middle", mark: <path fillRule="evenodd" d="M0 0H48V28H0ZM24 5a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z" /> },
  { style: "sweep", label: "Sweep", hint: "Slides away to one side", mark: <path d="M22 0H48V28H22Z" />, with: { from: "left" } },
  { style: "curtain", label: "Curtain", hint: "Parts from the middle, left and right", mark: <path d="M0 0H13V28H0ZM35 0H48V28H35Z" /> },
  { style: "shutter", label: "Shutter", hint: "Parts from the middle, up and down", mark: <path d="M0 0H48V8H0ZM0 20H48V28H0Z" /> },
  { style: "cascade", label: "Cascade", hint: "Many fine steps, falling from the middle outwards", mark: <path d="M0 0H8V6H14V13H20V21H28V13H34V6H40V0H48V28H0Z" />, with: { steps: 16, leaves: "down" } },
  { style: "wave", label: "Wave", hint: "Lifts away with a flowing, wavy edge", mark: <path d="M0 0H48V12Q42 20 36 14T24 14T12 14T0 14Z" />, with: { leaves: "up" } },
];

/** The whole page's look: the brand, colours, type and spacing. */
export function PageSettings({ theme, resolved, setTheme, pickLogo, playOpening }: PageSettingsProps) {
  const { preloader } = theme;
  const setOpening = (patch: Partial<Preloader>, coalesce?: string) => setTheme({ preloader: { ...preloader, ...patch } }, coalesce && `preloader:${coalesce}`);
  /** For a choice made in one click: shown at once. */
  const tryOpening = (patch: Partial<Preloader>) => {
    setOpening(patch);
    playOpening();
  };
  const swatches = [resolved.colors.bg, resolved.colors.surface, resolved.colors.text, resolved.colors.heading, resolved.colors.accent, "#FFFFFF", "#000000"];
  const color = (key: keyof LookbookTheme) => (value: string | null) => value && setTheme({ [key]: value } as Partial<LookbookTheme>, `color:${key}`);
  const headingFont = fontOf(theme.headingFont);
  const displayFont = fontOf(theme.displayFont);

  return (
    <div>
      <Section title="Ready-made looks">
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 lg:grid-cols-3">
          {LOOKS.map((look) => {
            const active = (Object.keys(look.theme) as (keyof typeof look.theme)[]).every((key) => theme[key] === look.theme[key]);
            return (
              <button
                key={look.id}
                type="button"
                aria-pressed={active}
                onClick={() => !active && setTheme(look.theme)}
                style={{ background: look.theme.bgColor, color: look.theme.headingColor }}
                className={cn("flex h-12 flex-col items-center justify-center gap-1 rounded-md border transition-colors", active ? "border-gold ring-2 ring-gold" : "border-white/[0.08] hover:border-gold/60")}
              >
                <span className="text-[17px] leading-none" style={{ fontFamily: fontOf(look.theme.displayFont).family }}>
                  A<span style={{ color: look.theme.accentColor }}>a</span>
                </span>
                <span className="text-[10px] font-medium leading-none">{look.label}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Brand">
        <div className={HALVES}>
          <Field label="Logo" hint="A PNG with a clear background works best.">
            <div className="flex items-center gap-2.5">
              <div className="relative shrink-0">
                <button type="button" onClick={pickLogo} className="flex h-12 w-16 items-center justify-center overflow-hidden rounded-lg border border-white/[0.08] p-1" style={{ background: resolved.colors.bg }}>
                  {theme.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- the logo's own file, transparency intact
                    <img src={theme.logo.url} alt="" className="max-h-full max-w-full object-contain" />
                  ) : (
                    <ImagePlus size={16} className="text-faint" />
                  )}
                </button>
                {/* Always at the picture's top right, as on every card. */}
                {theme.logo && (
                  <button
                    type="button"
                    onClick={() => setTheme({ logo: null })}
                    title="Remove"
                    aria-label="Remove logo"
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white shadow transition-colors hover:bg-red-500"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
              <button type="button" onClick={pickLogo} className="flex items-center gap-1 rounded-md border border-white/[0.08] px-2 py-1 text-[11.5px] font-medium text-cream hover:border-gold/40">
                <RefreshCw size={11} /> {theme.logo ? "Replace" : "Add logo"}
              </button>
            </div>
          </Field>
          <Field label="Brand name" hint="Shown at the top of the page, beside the logo or on its own.">
            <TextInput value={theme.brandName} onChange={(brandName) => setTheme({ brandName }, "brandName")} placeholder="Your brand" />
          </Field>
          <Field label="Position" hint="Where the logo and brand name sit at the top of the page, or hide them.">
            <Segmented
              stack
              itemWidth={LAYOUT_ITEM}
              options={[
                { id: "left", label: "Left", icon: <AlignLeft /> },
                { id: "center", label: "Centre", icon: <AlignCenter /> },
                { id: "right", label: "Right", icon: <AlignRight /> },
                { id: "hidden", label: "Hide", icon: <EyeOff />, title: "Hide the logo and brand name" },
              ]}
              value={theme.logoPlacement}
              onChange={(logoPlacement) => setTheme({ logoPlacement })}
            />
          </Field>
          {theme.logo && (
            <Field label="Logo size">
              <Range value={theme.logoSize} min={20} max={120} step={2} onChange={(logoSize) => setTheme({ logoSize }, "logoSize")} format={(value) => `${value}px`} />
            </Field>
          )}
        </div>
      </Section>

      <Section title="Opening">
        <Field label="Opening animation" hint="Plays once when a client opens the page: one colour that moves away to show it. A tap skips it." inline>
          <Toggle label="Opening animation" checked={preloader.enabled} onChange={(enabled) => (enabled ? tryOpening({ enabled }) : setOpening({ enabled }))} />
        </Field>
        {preloader.enabled && (
          <>
            <button type="button" onClick={playOpening} className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-gold/40 bg-gold/10 text-[11.5px] font-medium text-gold transition-colors hover:bg-gold/20">
              <Play size={11} /> Play it
            </button>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8 lg:grid-cols-4">
              {OPENINGS.map(({ style, label, hint, mark, with: own }) => {
                const active = preloader.style === style;
                return (
                  <button
                    key={style}
                    type="button"
                    title={hint}
                    aria-pressed={active}
                    onClick={() => (active ? playOpening() : tryOpening({ style, ...own }))}
                    className={cn("overflow-hidden rounded-md border bg-white pb-1 transition-colors", active ? "border-gold ring-1 ring-gold" : "border-white/[0.08] hover:border-gold/60")}
                  >
                    <svg aria-hidden viewBox="0 0 48 28" className="block w-full fill-cream">
                      {mark}
                    </svg>
                    <span className={cn("mt-1 block text-[9.5px] font-medium leading-none", active ? "text-gold" : "text-cream")}>{label}</span>
                  </button>
                );
              })}
            </div>
            <div className={HALVES}>
              <Field label="Show text" hint="The words come in one by one on the colour, then go, and the page opens." inline>
                <Toggle label="Show text" checked={preloader.showText} onChange={(showText) => tryOpening({ showText })} />
              </Field>
              {preloader.showText && (
                <Field label="Your text" hint="Anything you like, over several lines if you wish. Left empty, it shows your brand name, or “Loading your experience”; Counter shows the number alone.">
                  <TextArea rows={2} value={preloader.text} onChange={(text) => setOpening({ text }, "text")} placeholder={theme.brandName || OPENING_WORDS} />
                </Field>
              )}
              {(preloader.showText || preloader.style === "counter") && (
                <>
                  <Field label="Text size">
                    <Range value={preloader.textSize} min={40} max={220} step={5} onChange={(textSize) => setOpening({ textSize }, "textSize")} format={(value) => `${value}%`} />
                  </Field>
                  <Field label="Text font">
                    <FontPicker value={preloader.textFont ?? theme.displayFont} onChange={(textFont) => tryOpening({ textFont })} />
                  </Field>
                  <Field label="Text position">
                    <Segmented
                      options={[
                        { id: "top", label: "Top" },
                        { id: "middle", label: "Middle" },
                        { id: "bottom", label: "Bottom" },
                      ]}
                      value={preloader.textPlace}
                      onChange={(textPlace) => tryOpening({ textPlace })}
                    />
                  </Field>
                  <Field label="Text colour">
                    <ColorField value={preloader.wordsColor} onChange={(wordsColor) => setOpening({ wordsColor }, "wordsColor")} swatches={swatches} allowClear clearLabel="Automatic" />
                  </Field>
                </>
              )}
              <Field label="Screen colour">
                <ColorField value={preloader.color} onChange={(next) => next && setOpening({ color: next }, "color")} swatches={swatches} />
              </Field>
              {(preloader.style === "classic" || preloader.style === "cascade") && (
                <Field label="Steps" hint="How many columns it is cut into. Fewer are bolder, more are finer.">
                  <Range value={preloader.steps} min={4} max={24} onChange={(steps) => setOpening({ steps }, "steps")} />
                </Field>
              )}
              <Field label="Speed">
                <Segmented
                  options={[
                    { id: "calm", label: "Calm" },
                    { id: "normal", label: "Normal" },
                    { id: "quick", label: "Quick" },
                  ]}
                  value={preloader.speed}
                  onChange={(speed) => tryOpening({ speed })}
                />
              </Field>
              {(preloader.style === "classic" || preloader.style === "sweep") && (
                <Field label="Starts from">
                  <Segmented
                    options={[
                      { id: "left", label: "Left", icon: <ArrowRight /> },
                      { id: "right", label: "Right", icon: <ArrowLeft /> },
                    ]}
                    value={preloader.from}
                    onChange={(from) => tryOpening({ from })}
                  />
                </Field>
              )}
              {(preloader.style === "classic" || preloader.style === "cascade" || preloader.style === "wave") && (
                <Field label="Leaves">
                  <Segmented
                    options={[
                      { id: "up", label: "Upwards", icon: <ArrowUp /> },
                      { id: "down", label: "Downwards", icon: <ArrowDown /> },
                    ]}
                    value={preloader.leaves}
                    onChange={(leaves) => tryOpening({ leaves })}
                  />
                </Field>
              )}
              <Field label="Holds for" hint="How long it covers the page. At least a second and a half when it counts, or has words or the logo, so they can be read. It waits a little longer for a slow first photo.">
                <Range value={preloader.hold} min={0} max={3} step={0.1} onChange={(hold) => setOpening({ hold }, "hold")} format={(value) => `${value}s`} />
              </Field>
              {theme.logo && (
                <Field label="Show the logo" inline>
                  <Toggle label="Show the logo" checked={preloader.showLogo} onChange={(showLogo) => tryOpening({ showLogo })} />
                </Field>
              )}
              <Field label="First visit only" hint="Someone coming back goes straight to the page." inline>
                <Toggle label="First visit only" checked={preloader.onceOnly} onChange={(onceOnly) => setOpening({ onceOnly })} />
              </Field>
            </div>
          </>
        )}
      </Section>

      <Section title="Colours">
        <div className={HALVES}>
          <Field label="Page background">
            <ColorField value={theme.bgColor} onChange={color("bgColor")} swatches={swatches} />
          </Field>
          <Field label="Background style" hint="Solid is one flat colour; Glow adds a soft light at the top; Gradient fades gently down the page.">
            <Segmented
              stack
              itemWidth={LAYOUT_ITEM}
              value={theme.background}
              options={[
                { id: "solid", label: "Solid", icon: <Square /> },
                { id: "glow", label: "Glow", icon: <Sun /> },
                { id: "gradient", label: "Gradient", icon: <Blend /> },
              ]}
              onChange={(background) => setTheme({ background })}
            />
          </Field>
          <Field label="Soft background" hint="Cards set to a soft background.">
            <ColorField value={theme.surfaceColor} onChange={color("surfaceColor")} swatches={swatches} />
          </Field>
          <Field label="Accent" hint="Buttons, small headings and ornaments.">
            <ColorField value={theme.accentColor} onChange={color("accentColor")} swatches={swatches} />
          </Field>
          <Field label="Titles">
            <ColorField value={theme.headingColor} onChange={color("headingColor")} swatches={swatches} />
          </Field>
          <Field label="Text">
            <ColorField value={theme.textColor} onChange={color("textColor")} swatches={swatches} />
          </Field>
          <Field label="Quiet text" hint="Captions, labels and small print.">
            <ColorField value={theme.mutedColor} onChange={color("mutedColor")} swatches={swatches} />
          </Field>
          <Field label="Words on accent buttons">
            <ColorField value={theme.accentTextColor} onChange={color("accentTextColor")} swatches={swatches} />
          </Field>
        </div>
      </Section>

      <Section title="Fonts">
        <div className={HALVES}>
          <Field label="Big titles" hint="The hero's name.">
            <FontPicker value={theme.displayFont} onChange={(displayFont) => setTheme({ displayFont })} />
          </Field>
          <Field label="Titles">
            <FontPicker value={theme.headingFont} onChange={(headingFont) => setTheme({ headingFont })} />
          </Field>
          <Field label="Text">
            <FontPicker value={theme.bodyFont} onChange={(bodyFont) => setTheme({ bodyFont })} />
          </Field>
          <Field label="Text size" hint="The size of body text across the page.">
            <Range value={theme.baseSize} min={13} max={21} onChange={(baseSize) => setTheme({ baseSize }, "baseSize")} format={(value) => `${value}px`} />
          </Field>
          <Field label="Title letter spacing">
            <Range value={Math.round(theme.headingTracking * 100)} min={-4} max={30} onChange={(value) => setTheme({ headingTracking: value / 100 }, "tracking")} format={(value) => `${value / 100}em`} />
          </Field>
          {(headingFont.variable || displayFont.variable) && (
            <Field label="Title weight">
              <Range value={theme.headingWeight} min={300} max={900} step={100} onChange={(headingWeight) => setTheme({ headingWeight }, "weight")} />
            </Field>
          )}
          <ToggleField label="Titles in capitals" checked={theme.headingUppercase} onChange={(headingUppercase) => setTheme({ headingUppercase })} />
        </div>
      </Section>

      <Section title="Spacing" defaultOpen={false}>
        <div className={HALVES}>
          <Field label="Corners" hint="Rounding of cards and pictures across the page.">
            <Range value={theme.radius} min={0} max={40} onChange={(radius) => setTheme({ radius }, "radius")} format={(value) => `${value}px`} />
          </Field>
          <Field label="Space between cards">
            <Range value={theme.gap} min={0} max={120} step={4} onChange={(gap) => setTheme({ gap }, "gap")} format={(value) => `${value}px`} />
          </Field>
          <Field label="Content width" hint="How wide the page gets on a large screen.">
            <Range value={theme.maxWidth} min={720} max={1440} step={20} onChange={(maxWidth) => setTheme({ maxWidth }, "maxWidth")} format={(value) => `${value}px`} />
          </Field>
        </div>
      </Section>
    </div>
  );
}

/** A font list where each name is set in its own face. */
function FontPicker({ value, onChange }: { value: FontId; onChange: (value: FontId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismissable(ref, open, close);
  const current = fontOf(value);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 text-left hover:border-gold/30"
      >
        <span className="truncate text-[15px] text-cream" style={{ fontFamily: current.family }}>
          {current.label}
        </span>
        <ChevronDown size={13} className="shrink-0 text-faint" />
      </button>
      {open && (
        <div className="slim-scrollbar absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-white/[0.1] bg-surface-raised p-1 shadow-xl">
          {(["serif", "display", "script", "sans"] as const).map((category) => (
            <div key={category}>
              <p className="px-2 pb-0.5 pt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-faint">{category === "sans" ? "Sans serif" : category}</p>
              {FONT_LIST.filter((font) => font.category === category).map((font) => (
                <button
                  key={font.id}
                  type="button"
                  onClick={() => {
                    onChange(font.id);
                    setOpen(false);
                  }}
                  className={cn("flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-white/[0.05]", font.id === value && "bg-gold/10")}
                >
                  <span className="text-[16px] text-cream" style={{ fontFamily: font.family }}>
                    {font.label}
                  </span>
                  {font.id === value && <Check size={12} className="text-gold" />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
