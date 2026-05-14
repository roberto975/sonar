import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  // 800 added for the wordmark hero on the login surface (Sprint 0
  // passo 7). 400-700 cover body / labels / buttons everywhere else.
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sonar",
  description: "Avaliação 360 com anonimato auditável.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
      // Browser extensions (e.g., color/design tools like Briggs)
      // inject attributes on <html> after the server-rendered HTML
      // arrives, which produces a hydration mismatch on Roberto's
      // dev browser. The mismatch is cosmetic — extensions do not
      // exist in end-user production browsers as a rule — and the
      // suppression is scoped to the root element, not deep into
      // the tree where real mismatches would still surface.
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
