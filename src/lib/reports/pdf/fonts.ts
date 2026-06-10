import path from "node:path";

import { Font } from "@react-pdf/renderer";

/**
 * Inter for the PDF document — the brand typeface (globals.css --font-sans).
 * Static OTFs vendored in public/fonts (SIL OFL, license alongside),
 * registered by FILESYSTEM PATH, deliberately not by URL: a URL fetch to our
 * own /fonts/* goes through the auth proxy, which redirects the (cookieless)
 * request to /login — fontkit then receives an HTML page and dies with
 * "Unknown font format" (found the hard way, 2026-06-10). The fs path works
 * in dev out of the box and on Vercel via the outputFileTracingIncludes
 * entry in next.config.ts, which bundles public/fonts into the PDF route's
 * function.
 *
 * Registration is module-global in react-pdf, so it runs once per server
 * instance (guarded). Hyphenation is disabled — react-pdf's default
 * hyphenator is English-trained and mangles Portuguese words; unbroken
 * words wrap whole, which reads better in a report.
 */

let registered = false;

export function registerPdfFonts(): void {
  if (registered) return;
  registered = true;

  const fontsDir = path.join(process.cwd(), "public", "fonts");
  Font.register({
    family: "Inter",
    fonts: [
      { src: path.join(fontsDir, "Inter-Regular.otf"), fontWeight: 400 },
      { src: path.join(fontsDir, "Inter-SemiBold.otf"), fontWeight: 600 },
      { src: path.join(fontsDir, "Inter-ExtraBold.otf"), fontWeight: 800 },
    ],
  });

  Font.registerHyphenationCallback((word) => [word]);
}
