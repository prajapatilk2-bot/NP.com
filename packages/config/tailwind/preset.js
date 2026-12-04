/**
 * NutroPact design tokens — shared Tailwind preset.
 * Brand values are placeholders and are finalised with the storefront (Step 4).
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: "#0B6E4F", 50: "#ECF8F3", 500: "#0B6E4F", 600: "#095A41", 900: "#04271C" },
        accent: { DEFAULT: "#F26B1D", 500: "#F26B1D", 600: "#D85A12" },
        ink: { DEFAULT: "#0F172A", muted: "#475569" },
        surface: { DEFAULT: "#FFFFFF", subtle: "#F8FAFC" }
      },
      fontFamily: { sans: ["var(--font-sans)", "system-ui", "sans-serif"], display: ["var(--font-display)", "system-ui", "sans-serif"] },
      borderRadius: { card: "0.75rem" }
    }
  }
};
