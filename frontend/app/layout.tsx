import type { Metadata } from "next";
import "./globals.css";
import Script from "next/script";

export const metadata: Metadata = {
  title: "Crossword Notes",
  description: "Turn notes into a crossword",
  icons: {
    icon: "/favicon.ico",
  },
  openGraph: {
    title: "Crossword Notes",
    description: "Turn notes into a crossword",
    url: "https://crosswordnotes.com",
    siteName: "CrosswordNotes",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Crossword Notes",
    description: "Turn notes into a crossword",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        {/* Google AdSense Verification Script */}
        <Script
          async
          strategy="afterInteractive"
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2314612012033368"
          crossOrigin="anonymous"
        />
      </head>

      <body className="geoBody">{children}</body>
    </html>
  );
}
