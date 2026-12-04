import { Barlow, Barlow_Condensed } from "next/font/google";

// Self-hosted at build time by next/font (no requests to Google from the browser,
// so the CSP can stay font-src 'self').
export const body = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-barlow", display: "swap" });
export const display = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-barlow-condensed", display: "swap" });
