import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Noto_Sans_Arabic, Plus_Jakarta_Sans } from "next/font/google";

import { APP_DIRECTION, APP_LOCALE, BRAND_NAME } from "@/lib/constants";
import { AppProviders } from "@/providers/app-providers";

import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});

/** Arabic glyphs for user-written content (notes, branch names, refund reasons); the browser only downloads it when Arabic text is on the page. */
const notoArabic = Noto_Sans_Arabic({
  variable: "--font-arabic",
  subsets: ["arabic"],
  display: "swap",
});

const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `${BRAND_NAME} — Clinical skincare, personalised by AI`,
    template: `%s | ${BRAND_NAME}`,
  },
  description:
    "Shop authentic skincare and beauty in Egypt with AI skin analysis, personalised routines, home delivery and branch pickup.",
  applicationName: BRAND_NAME,
  icons: {
    icon: "/brand/ore-care-logo-mark.png",
    apple: "/brand/ore-care-logo.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#5543d1",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={APP_LOCALE} dir={APP_DIRECTION} className={`${jakarta.variable} ${notoArabic.variable} ${cormorant.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
