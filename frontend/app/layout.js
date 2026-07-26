import { Geist } from "next/font/google";
import "./globals.css";
import Providers from "./providers";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
});

export const metadata = {
  title: "SmartFace | AI Attendance System",
  description: "AI-based live facial attendance system",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={geist.variable}><Providers>{children}</Providers></body>
    </html>
  );
}