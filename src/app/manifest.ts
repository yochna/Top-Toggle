import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tap & Toggle",
    short_name: "Tap & Toggle",
    description: "Book home repairs with society-approved Pros and follow every step.",
    start_url: "/go",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#FBF9F3",
    theme_color: "#0E7A57",
    categories: ["lifestyle", "productivity", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
