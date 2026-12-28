import type { Metadata } from "next";
import { Inter_Tight } from "next/font/google";
import "./globals.css";

const THEME_SCRIPT = `try{var t=localStorage.getItem("offradius_theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t}catch(e){}`;

const font = Inter_Tight({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Offradius Portal",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={font.className} suppressHydrationWarning>
      <head>
        {/* Picks the saved theme before the page paints, so there is no light flash in dark mode. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
