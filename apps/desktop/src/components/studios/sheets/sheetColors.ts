import { useEffect, useState } from "react";
import type { SheetColor, StandardHue, StandardShade } from "@karli/sheets";

export const HUES: StandardHue[] = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "magenta"];
export const SHADES: StandardShade[] = [100, 200, 300, 400, 600, 800];

/** Base scale, shades 100…800 (with 500 and 700). */
const BASE: Record<StandardHue, string[]> = {
  gray: ["#e0e0e0", "#c2c2c2", "#a4a4a4", "#878787", "#6b6b6b", "#515151", "#383838", "#202020"],
  red: ["#fad6d6", "#f4abab", "#ec7e7e", "#e34948", "#b93535", "#8e2626", "#641919", "#3c0e0e"],
  orange: ["#f7d8cb", "#f4ae94", "#ec835a", "#d95926", "#ae461c", "#863311", "#5d230b", "#371407"],
  yellow: ["#f9dca4", "#fab219", "#db9300", "#b77700", "#945d00", "#734500", "#512e00", "#311a00"],
  green: ["#caeac7", "#91d68b", "#55bf50", "#0ca30c", "#008300", "#006300", "#074506", "#11260f"],
  teal: ["#bfebdb", "#7ad7b4", "#3bbd8c", "#199e70", "#0f7e5c", "#065f49", "#034235", "#022720"],
  blue: ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b", "#032042"],
  purple: ["#dfdbfd", "#bfb9f5", "#a096eb", "#8173e3", "#6250d6", "#4a3aa7", "#322777", "#1d1649"],
  magenta: ["#f9d4e2", "#f3a8c3", "#e87ba4", "#d55181", "#ad3d66", "#862a4c", "#5e1c34", "#390f1f"],
};

/** Fills in dark sheets: a pale tint stays a quiet tint. Index follows SHADES. */
const DARK_FILL: Record<StandardHue, string[]> = {
  gray: ["#2c2c2c", "#383838", "#444444", "#515151", "#5e5e5e", "#6b6b6b"],
  red: ["#501313", "#641919", "#791f1f", "#8e2626", "#a32d2d", "#b93535"],
  orange: ["#4a1b09", "#5d230b", "#712b0e", "#863311", "#9a3c16", "#ae461c"],
  yellow: ["#412400", "#512e00", "#623900", "#734500", "#835100", "#945d00"],
  green: ["#0f350d", "#074506", "#055404", "#006300", "#007300", "#008300"],
  teal: ["#03342a", "#034235", "#04503f", "#065f49", "#0a6e52", "#0f7e5c"],
  blue: ["#072b56", "#0d366b", "#124280", "#184f95", "#1e5caa", "#256abf"],
  purple: ["#271e60", "#322777", "#3e308f", "#4a3aa7", "#5645be", "#6250d6"],
  magenta: ["#4b1529", "#5e1c34", "#722340", "#862a4c", "#993359", "#ad3d66"],
};

const SHADE_INDEX: Record<number, number> = { 100: 0, 200: 1, 300: 2, 400: 3, 500: 4, 600: 5, 700: 6, 800: 7 };
/** Font colours swap ends in dark sheets. */
const DARK_TEXT_SHADE: Record<number, number> = { 100: 800, 200: 700, 300: 600, 400: 500, 600: 400, 800: 100 };

export function baseHex(hue: StandardHue, shade: number): string {
  return BASE[hue][SHADE_INDEX[shade] ?? 3]!;
}

export function fillHex(c: SheetColor | undefined, dark: boolean): string | null {
  if (!c || c.kind === "none") return null;
  if (c.kind === "rgb") return c.hex;
  if (dark) return DARK_FILL[c.hue][SHADES.indexOf(c.shade)] ?? baseHex(c.hue, c.shade);
  return baseHex(c.hue, c.shade);
}

export function fontHex(c: SheetColor | undefined, dark: boolean): string | null {
  if (!c || c.kind === "none") return null;
  if (c.kind === "rgb") return c.hex;
  return baseHex(c.hue, dark ? DARK_TEXT_SHADE[c.shade] ?? c.shade : c.shade);
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Ink that reads on a fill: near-black or warm white, whichever contrasts more. */
export function autoTextOn(fill: string): string {
  const dark = "#0b0b0b";
  const light = "#f0efec";
  const cd = contrast(fill, dark);
  const cl = contrast(fill, light);
  if (Math.max(cd, cl) < 4.5) return cd >= cl ? "#000000" : "#ffffff";
  return cd >= cl ? dark : light;
}

/** Dropdown chip colours. */
export function chipColors(c: SheetColor | undefined, dark: boolean): { bg: string; fg: string } | null {
  const bg = fillHex(c, dark);
  return bg ? { bg, fg: autoTextOn(bg) } : null;
}

/** Reference colours while typing a formula. */
export const REF_TINTS = ["#6250d6", "#008300", "#ad3d66", "#0f7e5c", "#ae461c"];

/** Watches the app's light/dark mode. */
export function useIsDark(): boolean {
  const read = (): boolean => {
    const t = document.documentElement.dataset.theme;
    if (t === "dark") return true;
    if (t === "light") return false;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  };
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const update = () => setDark(read());
    mq?.addEventListener("change", update);
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      mq?.removeEventListener("change", update);
      mo.disconnect();
    };
  }, []);
  return dark;
}

