import type { NextConfig } from "next";

/**
 * Security headers (Sprint 4 hardening, 2026-06-10). Applied to every route.
 *
 * Deliberately NOT here yet: a full Content-Security-Policy (script-src/
 * style-src). Next.js App Router injects inline scripts/styles, so a strict
 * CSP needs per-request nonces wired through the proxy — a change with real
 * breakage risk that deserves its own slice (TODO.md). `frame-ancestors`
 * doesn't depend on nonces, so the clickjacking half of CSP ships now,
 * doubled by X-Frame-Options for older browsers.
 */
const securityHeaders = [
  {
    // 2 years, subdomains included. Vercel always serves HTTPS; this makes
    // browsers refuse downgraded connections after first contact.
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  {
    // Never MIME-sniff responses — declared Content-Type is authoritative.
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    // Cross-origin navigation leaks origin only; same-origin keeps full URL.
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    // The app never renders inside a frame — closes clickjacking.
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    // The app uses none of these browser capabilities; deny them outright so
    // a compromised dependency can't quietly request them.
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  // The PDF routes register Inter from public/fonts via FILESYSTEM path
  // (not URL — a self-fetch would hit the auth proxy and get the /login
  // redirect instead of the font; see src/lib/reports/pdf/fonts.ts).
  // Vercel only bundles files a function provably needs; these entries
  // force the font files into each PDF route's function output.
  outputFileTracingIncludes: {
    "/relatorio/[cycleId]/pdf": ["./public/fonts/**"],
    "/admin/ciclos/[id]/relatorio/[evaluateeId]/pdf": ["./public/fonts/**"],
    "/devolutivas/[cycleId]/[evaluateeId]/pdf": ["./public/fonts/**"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/admin/funcionarios",
        destination: "/admin/colaboradores",
        permanent: true,
      },
      {
        source: "/admin/funcionarios/:path*",
        destination: "/admin/colaboradores/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
