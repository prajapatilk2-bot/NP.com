/**
 * NutroPact design tokens — shared Tailwind preset (Tailwind v3).
 * Extends (never replaces) Tailwind's default spacing, radius and shadow scales.
 * Neutral scale = Tailwind's built-in `zinc` (zinc-50 … zinc-950).
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: "#FF6B00", dark: "#E05A00" }, // bold orange — energy, sport
        secondary: { DEFAULT: "#1A1A2E" }, // deep navy — premium, trust
        accent: { DEFAULT: "#00D4AA" }, // teal — health, freshness
        success: { DEFAULT: "#22C55E" },
        error: { DEFAULT: "#EF4444" },
        warning: { DEFAULT: "#F59E0B" }
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "sans-serif"],
        display: ["var(--font-syne)", "Syne", "sans-serif"]
      }
    }
  },
  // Plain-function plugin (no `tailwindcss/plugin` import so this file stays dependency-free).
  plugins: [
    function nutropactComponents({ addComponents }) {
      addComponents({
        ".btn-primary": { "@apply bg-primary text-white hover:bg-primary-dark": {} },
        ".btn-secondary": { "@apply bg-secondary text-white hover:bg-secondary/90": {} },
        ".card": { "@apply bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-zinc-100": {} },
        ".badge-sale": { "@apply bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded": {} }
      });
    }
  ]
};
