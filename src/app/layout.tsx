import type { Metadata } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { getWhitelabel } from "@/lib/tenant";
import { brandCss, safeUrl } from "@/lib/brand";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const wl = await getWhitelabel();
  const name = wl?.name ?? "Brix Connect";
  const icon = safeUrl(wl?.faviconUrl);
  return {
    title: { default: name, template: `%s · ${name}` },
    icons: icon ? { icon } : undefined,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const wl = await getWhitelabel();
  const css = brandCss(wl?.colors);
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable} h-full antialiased`}>
      <head>{css ? <style>{css}</style> : null}</head>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
