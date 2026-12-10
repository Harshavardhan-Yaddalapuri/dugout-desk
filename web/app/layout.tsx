import { assumptionLines, defaultRules } from "@dugout-desk/api/rules";
import type { ReactNode } from "react";
import { Footer } from "./footer";
import "./globals.css";
import { readNotice } from "../lib/files";

export const runtime = "nodejs";

export const metadata = {
  title: "dugout-desk",
  description: "Pre-game bullpen board",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Footer lines={assumptionLines(defaultRules)} notice={readNotice()} />
        <script src="/client-error.js" />
      </body>
    </html>
  );
}
