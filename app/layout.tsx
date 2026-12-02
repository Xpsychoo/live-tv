import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./features.css";

export const metadata: Metadata = {
  title: "Live TV",
  description: "Watch free, publicly available live TV channels from any M3U / IPTV playlist.",
  applicationName: "Live TV",
  appleWebApp: { capable: true, title: "Live TV", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0b0d12",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
