import type { Config } from "tailwindcss";
import preset from "@nutropact/config/tailwind/preset.js";

const config: Config = {
  presets: [preset as Partial<Config>],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Brand colours are editable in admin Settings: the root layout sets these variables (lib/brand.ts); the fallbacks are the preset's defaults.
      colors: {
        primary: { DEFAULT: "rgb(var(--color-primary-rgb, 255 107 0) / <alpha-value>)", dark: "rgb(var(--color-primary-dark-rgb, 224 90 0) / <alpha-value>)" },
        accent: { DEFAULT: "rgb(var(--color-accent-rgb, 0 212 170) / <alpha-value>)" },
      },
    },
  },
};

export default config;
