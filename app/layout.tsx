import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./features.css";
import "./legacy.css";
import "./lite.css";
import { LEGACY_SCRIPT } from "./legacy-script";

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
    // The legacy script adds classes to <html> on old engines before React loads.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: LEGACY_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
