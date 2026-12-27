import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";

import { THEME_SCRIPT } from "@/lib/theme";

import "./globals.css";

/**
 * The two families the legacy design is built on, Cormorant Garamond and DM Sans, served
 * from this repository. That keeps `font-src 'self'` achievable, removes a third-party
 * origin from the critical path of a page that renders someone's private conversations,
 * and lets the image build without asking Google, whose answers it cannot always read.
 *
 * Each family comes in two files: the Latin one, and accented letters and currency signs
 * such as ₹, which the browser fetches only when a page uses one. `globals.css` joins them.
 * The list of those characters stands here twice because next/font reads only literals.
 */
const display = localFont({
  src: "./fonts/cormorant-garamond-latin.woff2",
  weight: "400 700",
  variable: "--font-display-latin",
  adjustFontFallback: "Times New Roman",
});

const displayExt = localFont({
  src: "./fonts/cormorant-garamond-latin-ext.woff2",
  weight: "400 700",
  variable: "--font-display-ext",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
});

const body = localFont({
  src: "./fonts/dm-sans-latin.woff2",
  weight: "300 700",
  variable: "--font-body-latin",
});

const bodyExt = localFont({
  src: "./fonts/dm-sans-latin-ext.woff2",
  weight: "300 700",
  variable: "--font-body-ext",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
});

export const metadata: Metadata = {
  title: { default: "Bella.ai", template: "%s · Bella" },
  description: "A personal AI companion.",
  applicationName: "Bella",
  // Nothing about the app is public, so keep it out of indexes entirely.
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Bella", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // On Android the keyboard would otherwise cover the field that is being written in.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#0B2545" },
  ],
};

// The CSP allows only scripts that carry this request's nonce (see middleware.ts). A page
// rendered at build time has none, and its scripts would all be blocked.
export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The browser hides the nonce from scripts, which React takes for a difference. */}
        <script nonce={nonce} suppressHydrationWarning>
          {THEME_SCRIPT}
        </script>
      </head>
      <body
        // Extensions such as Grammarly mark this tag before React sees it.
        suppressHydrationWarning
        className={`${display.variable} ${displayExt.variable} ${body.variable} ${bodyExt.variable}`}
      >
        <noscript>
          <p style={{ padding: "2rem", fontFamily: "system-ui" }}>
            Bella needs JavaScript to run. Please enable it and reload.
          </p>
        </noscript>
        {children}
      </body>
    </html>
  );
}
