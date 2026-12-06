import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BahtRoute — know your baht before you send",
  description:
    "Compare every Solana → Thai baht cash-out route on Bitkub: sell as-is or swap to USDT, USDC or SOL first. Live quotes, then wallet-signed swap and deposit.",
  openGraph: {
    title: "BahtRoute",
    description: "Know your baht before you send.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#d6dde6",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:ital,wght@0,400;0,500;0,600;1,400&family=IBM+Plex+Mono:wght@400;500&family=Newsreader:ital,opsz,wght@0,6..72,600;1,6..72,600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
