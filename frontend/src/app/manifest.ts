import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VuaPhim",
    short_name: "VuaPhim",
    description: "Xem phim trực tuyến chất lượng cao",
    start_url: "/phimhay",
    display: "standalone",
    background_color: "#06070b",
    theme_color: "#06070b",
    icons: [
      {
        src: "/icon.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
