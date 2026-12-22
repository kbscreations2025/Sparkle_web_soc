import type { MetadataRoute } from "next";

/** iPhones only allow system notifications for a site added to the Home Screen as an app, which this makes it. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sparkle",
    short_name: "Sparkle",
    start_url: "/",
    display: "standalone",
    icons: [{ src: "/logo/sparklelogo2.png", sizes: "340x340", type: "image/png" }],
  };
}
