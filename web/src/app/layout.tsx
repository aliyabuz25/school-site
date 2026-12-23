import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { Shell } from "@/components/Shell";
import { SiteProvider } from "@/components/SiteProvider";
import { LangProvider } from "@/i18n/LangProvider";
import { getCms } from "@/lib/cms";
import { SITE_URL } from "@/lib/meta";
import { readPhotoFiles } from "@/lib/photos";
import { SLOTS, type SlotName } from "@/lib/slots";
import "./globals.css";
import "./pages.css";
import "./sections.css";
import "./frame.css";

const nunito = Nunito({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font", display: "swap" });
const iconBold = localFont({ src: "../icons/bold.woff2", variable: "--icon-bold", display: "block", adjustFontFallback: false });
const iconFill = localFont({ src: "../icons/fill.woff2", variable: "--icon-fill", display: "block", adjustFontFallback: false });

export const revalidate = 30;
export const metadata: Metadata = { metadataBase: new URL(SITE_URL) };
export const viewport: Viewport = { themeColor: "#7b2ff7" };

const HOLD = `try{var l=localStorage.getItem("inclo_lang");if(l==="ru"||l==="en")document.documentElement.classList.add("lang-wait")}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [cms, photos] = await Promise.all([getCms(), readPhotoFiles()]);
  for (const name of Object.keys(SLOTS) as SlotName[]) if (cms.images?.[name]) photos.real[name] = photos.files[name] = cms.images[name];
  return (
    <html lang="az" className={`${nunito.variable} ${iconBold.variable} ${iconFill.variable}`} data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: HOLD }} />
        <LangProvider strings={cms.strings}>
          <SiteProvider value={{ cms, ...photos }}>
            <Shell>{children}</Shell>
          </SiteProvider>
        </LangProvider>
      </body>
    </html>
  );
}
