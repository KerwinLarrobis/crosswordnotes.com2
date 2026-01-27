import type { Metadata } from "next";
import "./globals.css";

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
      <body className="geoBody">{children}</body>
    </html>
  );
}
