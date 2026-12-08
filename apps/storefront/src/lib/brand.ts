/** Brand colour helpers. Colours come from admin Settings, so every value is validated before it reaches CSS. */
export const isHex = (v: string | undefined): v is string => !!v && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v);

function rgbOf(hex: string): [number, number, number] {
  const h = hex.slice(1);
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
}
const channels = ([r, g, b]: [number, number, number]) => `${r} ${g} ${b}`;
const darken = ([r, g, b]: [number, number, number], by = 0.12): [number, number, number] => [r, g, b].map((c) => Math.round(c * (1 - by))) as [number, number, number];

/**
 * CSS custom properties for the brand colours. Tailwind's `primary` / `accent` read the `-rgb` channel variables (see tailwind.config.ts),
 * so bg-primary, text-primary/80, ring-primary etc. all follow the setting. Invalid / empty colours emit nothing (the built-in colour stays).
 */
export function brandCss(primary: string | undefined, accent: string | undefined): string {
  const out: string[] = [];
  if (isHex(primary)) { const c = rgbOf(primary); out.push(`--color-primary:${primary}`, `--color-primary-rgb:${channels(c)}`, `--color-primary-dark-rgb:${channels(darken(c))}`); }
  if (isHex(accent)) out.push(`--color-accent:${accent}`, `--color-accent-rgb:${channels(rgbOf(accent))}`);
  return out.length ? `:root{${out.join(";")}}` : "";
}

/** next/image throws on a src that is neither absolute http(s) nor root-relative; admin-entered URLs are not trusted to be either. */
export const safeImageUrl = (v: string | undefined): string => (v && /^(https?:\/\/|\/(?!\/))/i.test(v.trim()) ? v.trim() : "");
