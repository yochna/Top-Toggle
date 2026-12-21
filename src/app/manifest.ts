import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tap & Toggle",
    short_name: "Tap & Toggle",
    description: "Book and track maintenance services in your residential society.",
    start_url: "/go",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F7F9F7",
    theme_color: "#16A36A",
    categories: ["lifestyle", "productivity", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
