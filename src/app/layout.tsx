import type { Metadata } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { getWhitelabel } from "@/lib/tenant";
import { brandCss, safeUrl } from "@/lib/brand";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"] });

/** Graphite is the default (set on <html> below); this applies a saved choice before first paint (also accepts ?theme=graphite|light to preview). */
const themeScript = `(function(){try{var ok=["light","graphite"];var q=new URLSearchParams(location.search).get("theme");if(q&&ok.indexOf(q)>-1)localStorage.setItem("theme",q);var t=localStorage.getItem("theme");if(t&&ok.indexOf(t)>-1)document.documentElement.dataset.theme=t;if(localStorage.getItem("sidebar")==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}})()`;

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
    <html lang="en" data-theme="graphite" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {css ? <style>{css}</style> : null}
      </head>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
