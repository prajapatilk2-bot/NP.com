import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NutroPact",
    short_name: "NutroPact",
    description: "Premium Sports Nutrition",
    start_url: "/",
    display: "standalone",
    background_color: "#1A1A2E",
    theme_color: "#FF6B00",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
