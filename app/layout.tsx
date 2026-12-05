import type { Metadata, Viewport } from "next";
import { body, display } from "./fonts";
import "./globals.css";
import Follow from "@/components/Follow";

export const metadata: Metadata = {
  title: "IPL 2027 Mock Auction",
  description: "Live mock auction: current player, bids, team purses and squads.",
};
export const viewport: Viewport = { themeColor: "#06080c", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`}>
      <body>
        <div className="site-main">{children}</div>
        <Follow />
      </body>
    </html>
  );
}
