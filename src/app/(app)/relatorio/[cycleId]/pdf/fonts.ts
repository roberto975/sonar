import { Font } from "@react-pdf/renderer";

/**
 * Inter for the PDF document — the brand typeface (globals.css --font-sans).
 * Static OTFs vendored in public/fonts (SIL OFL, license alongside) and
 * registered by URL against our own origin: the same files work in dev
 * (localhost) and on Vercel (public/ is served by the CDN; the lambda
 * filesystem is not guaranteed to carry public assets, so file paths are
 * NOT an option here).
 *
 * Registration is module-global in react-pdf, so it runs once per server
 * instance (guarded). Hyphenation is disabled — react-pdf's default
 * hyphenator is English-trained and mangles Portuguese words; unbroken
 * words wrap whole, which reads better in a report.
 */

let registeredOrigin: string | null = null;

export function registerPdfFonts(origin: string): void {
  if (registeredOrigin === origin) return;
  registeredOrigin = origin;

  Font.register({
    family: "Inter",
    fonts: [
      { src: `${origin}/fonts/Inter-Regular.otf`, fontWeight: 400 },
      { src: `${origin}/fonts/Inter-SemiBold.otf`, fontWeight: 600 },
      { src: `${origin}/fonts/Inter-ExtraBold.otf`, fontWeight: 800 },
    ],
  });

  Font.registerHyphenationCallback((word) => [word]);
}
