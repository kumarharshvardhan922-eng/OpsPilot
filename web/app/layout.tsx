import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/jetbrains-mono";
import { ClientProviders } from "@/components/ClientProviders";
import "./globals.css";

export const metadata: Metadata = {
  title: "OpsPilot — Operations Desk",
  description: "Human-in-the-loop refund and replacement operations console",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="porcelain" className="h-full antialiased">
      <body className="min-h-full font-sans">
        <ClientProviders>{children}</ClientProviders>
      </body>
    </html>
  );
}
