import type { Metadata } from "next";
import localFont from "next/font/local";
import { Providers } from "./providers";
import { themeBootScript } from "@/lib/theme";
import "./globals.css";

// Self-hosted (OFL, latin subset, variable weight) so the build never depends on reaching Google Fonts.
// The declared ranges match the weights the app loaded before (Inter 400-700, Space Grotesk 500-700),
// so a 400 heading still renders at 500 as it always has.
const inter = localFont({ src: "./fonts/inter-latin-wght.woff2", weight: "400 700", variable: "--font-inter", display: "swap" });
const grotesk = localFont({ src: "./fonts/space-grotesk-latin-wght.woff2", weight: "500 700", variable: "--font-sg", display: "swap" });

export const metadata: Metadata = {
  title: "Waypoint",
  description: "Internships, seminars, calls for papers and competitions ranked by how well they fit you.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning className={`${inter.variable} ${grotesk.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
