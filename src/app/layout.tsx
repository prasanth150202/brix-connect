import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { getWhitelabel } from "@/lib/tenant";
import { brandCss, safeUrl } from "@/lib/brand";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"] });

const THEMES = ["light", "graphite"];

/**
 * The server renders the saved theme and sidebar from cookies, so they hold even if React rebuilds <html>.
 * Before first paint, this script applies the localStorage copy (or ?theme=light|graphite) and renews the cookies.
 */
const prefsScript = `(function(){try{var d=document.documentElement.dataset,ok=${JSON.stringify(THEMES)};var keep=function(k,v){document.cookie=k+"="+v+"; path=/; max-age=31536000; samesite=lax"};var q=new URLSearchParams(location.search).get("theme");if(q&&ok.indexOf(q)>-1)localStorage.setItem("theme",q);var t=localStorage.getItem("theme");if(t&&ok.indexOf(t)>-1){d.theme=t;keep("theme",t)}var s=localStorage.getItem("sidebar");if(s==="collapsed"){d.sidebar=s;keep("sidebar",s)}else if(s===""){delete d.sidebar;keep("sidebar","")}}catch(e){}})()`;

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
  const jar = await cookies();
  const saved = jar.get("theme")?.value;
  const theme = saved && THEMES.includes(saved) ? saved : "graphite";
  const sidebar = jar.get("sidebar")?.value === "collapsed" ? "collapsed" : undefined;
  return (
    <html lang="en" data-theme={theme} data-sidebar={sidebar} suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: prefsScript }} />
        {css ? <style>{css}</style> : null}
      </head>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
