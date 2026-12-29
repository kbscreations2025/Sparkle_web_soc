import type { LookbookTheme } from "./types";

type LookTheme = Pick<
  LookbookTheme,
  | "bgColor" | "surfaceColor" | "textColor" | "headingColor" | "mutedColor" | "accentColor" | "accentTextColor" | "background"
  | "displayFont" | "headingFont" | "bodyFont" | "headingUppercase" | "headingTracking" | "headingWeight" | "baseSize"
>;

/** Ready-made looks: colours, fonts and text size that go together. Never the logo, the spacing or the cards. */
export const LOOKS: { id: string; label: string; theme: LookTheme }[] = [
  {
    id: "clean",
    label: "Clean",
    // A new page's own style (BLANK_THEME), so it's also the way back.
    theme: { bgColor: "#FFFFFF", surfaceColor: "#F5F4F1", textColor: "#2A2826", headingColor: "#111111", mutedColor: "#77726C", accentColor: "#111111", accentTextColor: "#FFFFFF", background: "solid", displayFont: "inter", headingFont: "inter", bodyFont: "inter", headingUppercase: false, headingTracking: -0.015, headingWeight: 600, baseSize: 16 },
  },
  {
    id: "ivory",
    label: "Ivory",
    theme: { bgColor: "#FBF7EF", surfaceColor: "#F2EADB", textColor: "#40372B", headingColor: "#2B2318", mutedColor: "#75684F", accentColor: "#7D5C1E", accentTextColor: "#FFFFFF", background: "solid", displayFont: "playfair", headingFont: "playfair", bodyFont: "jost", headingUppercase: false, headingTracking: 0, headingWeight: 500, baseSize: 17 },
  },
  {
    id: "midnight",
    label: "Midnight",
    theme: { bgColor: "#0F0F10", surfaceColor: "#1B1A19", textColor: "#DDD8CF", headingColor: "#F7F2E8", mutedColor: "#A39C90", accentColor: "#D4B06A", accentTextColor: "#17130B", background: "glow", displayFont: "bodoni", headingFont: "bodoni", bodyFont: "jost", headingUppercase: false, headingTracking: 0, headingWeight: 500, baseSize: 17 },
  },
  {
    id: "blush",
    label: "Blush",
    theme: { bgColor: "#FDF6F4", surfaceColor: "#F7E7E3", textColor: "#4A3532", headingColor: "#3A2422", mutedColor: "#80625D", accentColor: "#96504A", accentTextColor: "#FFFFFF", background: "gradient", displayFont: "great-vibes", headingFont: "cormorant", bodyFont: "jost", headingUppercase: false, headingTracking: 0, headingWeight: 600, baseSize: 17 },
  },
  {
    id: "emerald",
    label: "Emerald",
    theme: { bgColor: "#0E2A22", surfaceColor: "#163A2F", textColor: "#DDE5DC", headingColor: "#F6EFDD", mutedColor: "#A3B8AB", accentColor: "#D9B871", accentTextColor: "#14261D", background: "solid", displayFont: "cinzel", headingFont: "cinzel", bodyFont: "montserrat", headingUppercase: true, headingTracking: 0.06, headingWeight: 500, baseSize: 15 },
  },
  {
    id: "editorial",
    label: "Editorial",
    theme: { bgColor: "#F1EFEC", surfaceColor: "#E4E0DB", textColor: "#33302D", headingColor: "#161514", mutedColor: "#65605A", accentColor: "#161514", accentTextColor: "#FFFFFF", background: "solid", displayFont: "italiana", headingFont: "marcellus", bodyFont: "montserrat", headingUppercase: true, headingTracking: 0.08, headingWeight: 400, baseSize: 15 },
  },
  {
    id: "champagne",
    label: "Champagne",
    theme: { bgColor: "#F3E9DA", surfaceColor: "#E9DBC6", textColor: "#463A2C", headingColor: "#2F2519", mutedColor: "#6A5B45", accentColor: "#7A5426", accentTextColor: "#FFFFFF", background: "gradient", displayFont: "italiana", headingFont: "cormorant", bodyFont: "jost", headingUppercase: false, headingTracking: 0.01, headingWeight: 600, baseSize: 17 },
  },
  {
    id: "platinum",
    label: "Platinum",
    theme: { bgColor: "#F4F6F8", surfaceColor: "#E6EAEE", textColor: "#2E353C", headingColor: "#151A1F", mutedColor: "#5A646E", accentColor: "#3C4A58", accentTextColor: "#FFFFFF", background: "solid", displayFont: "josefin", headingFont: "josefin", bodyFont: "inter", headingUppercase: true, headingTracking: 0.1, headingWeight: 400, baseSize: 15 },
  },
  {
    id: "sapphire",
    label: "Sapphire",
    theme: { bgColor: "#0D1B33", surfaceColor: "#162947", textColor: "#D9E0EC", headingColor: "#F5F7FB", mutedColor: "#9FAEC6", accentColor: "#C9D3E3", accentTextColor: "#0D1B33", background: "glow", displayFont: "cormorant", headingFont: "cormorant", bodyFont: "jost", headingUppercase: false, headingTracking: 0.01, headingWeight: 500, baseSize: 17 },
  },
  {
    id: "burgundy",
    label: "Burgundy",
    theme: { bgColor: "#3A0F1B", surfaceColor: "#4B1826", textColor: "#F0DEDB", headingColor: "#FBF1E6", mutedColor: "#CFAFAC", accentColor: "#DDB56C", accentTextColor: "#2B0A13", background: "solid", displayFont: "playfair", headingFont: "playfair", bodyFont: "montserrat", headingUppercase: false, headingTracking: 0, headingWeight: 500, baseSize: 15 },
  },
  {
    id: "mocha",
    label: "Mocha",
    theme: { bgColor: "#2A1D17", surfaceColor: "#392921", textColor: "#E8DCD0", headingColor: "#F8EEE2", mutedColor: "#BBA795", accentColor: "#D9A878", accentTextColor: "#21150F", background: "solid", displayFont: "dm-serif", headingFont: "dm-serif", bodyFont: "jost", headingUppercase: false, headingTracking: 0, headingWeight: 400, baseSize: 17 },
  },
  {
    id: "sage",
    label: "Sage",
    theme: { bgColor: "#EEF1EA", surfaceColor: "#DFE5D9", textColor: "#333B31", headingColor: "#1E261D", mutedColor: "#576154", accentColor: "#46593F", accentTextColor: "#FFFFFF", background: "solid", displayFont: "marcellus", headingFont: "marcellus", bodyFont: "jost", headingUppercase: false, headingTracking: 0.01, headingWeight: 400, baseSize: 17 },
  },
];
