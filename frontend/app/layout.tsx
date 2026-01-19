import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "Crossword Notes",
  description: "Turn notes into a crossword.",
  icons: {
    icon: "/favicon.ico",
  },
  openGraph: {
    title: "Crossword Notes",
    description: "Turn notes into a crossword.",
    url: "https://crosswordnotes.com",
    siteName: "Crossword Notes",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Crossword Notes",
    description: "Turn notes into a crossword.",
  },
};


export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
