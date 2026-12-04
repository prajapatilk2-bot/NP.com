import type { Config } from "tailwindcss";
import preset from "@nutropact/config/tailwind/preset.js";

const config: Config = {
  presets: [preset as Partial<Config>],
  content: ["./src/**/*.{ts,tsx}"]
};

export default config;
