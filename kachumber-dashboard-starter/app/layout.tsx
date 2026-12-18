import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kachumber | Operations",
  description: "Kachumber order operations dashboard"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
