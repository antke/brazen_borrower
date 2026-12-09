import type { MetadataRoute } from "next"
import mark from "@/images/borrower_mark.png"

// What Android needs to offer installing the app (core/install.ts): a name, a 192px and a 512px icon, a standalone window.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Brazen Borrower",
    short_name: "Borrower",
    description: "Who has whose Riftbound cards.",
    start_url: "/",
    display: "standalone",
    // The dark theme's --background (globals.css), as hex: a manifest takes no oklch.
    background_color: "#0d0d0f",
    theme_color: "#0d0d0f",
    icons: [
      { src: "/icon.png", sizes: "192x192", type: "image/png" },
      { src: mark.src, sizes: "512x512", type: "image/png" },
    ],
  }
}
