import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { APP_DIRECTION, APP_LOCALE } from "@/lib/constants";
import { publicEnv } from "@/lib/env";
import { AppProviders } from "@/providers/app-providers";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: publicEnv.NEXT_PUBLIC_APP_NAME,
    template: `%s | ${publicEnv.NEXT_PUBLIC_APP_NAME}`,
  },
  description: "ORÈ CARE clinical skincare operations and admin workspace.",
  icons: {
    icon: "/images/ore-care-logo.png",
    shortcut: "/images/ore-care-logo.png",
    apple: "/images/ore-care-logo.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang={APP_LOCALE}
      dir={APP_DIRECTION}
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-background text-foreground">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
