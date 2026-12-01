import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Design System Starter",
  description: "Next.js + Tailwind v4 starter with Figma-synced design tokens.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-background text-foreground font-sans antialiased">{children}</body>
    </html>
  );
}
