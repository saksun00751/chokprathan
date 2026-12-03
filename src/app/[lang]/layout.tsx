import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Thai, Noto_Sans_Khmer, Noto_Sans_Lao, Noto_Sans_Myanmar } from "next/font/google";
import { notFound } from "next/navigation";
import { lang as rootLang } from "next/root-params";
import { BRAND } from "@/config/brand";
import { ArtDefs } from "@/components/art/defs";
import { OpenInBrowser } from "@/components/shell/open-in-browser";
import { ToastProvider } from "@/components/ui/toast";
import { applyBranding } from "@/domain/branding";
import { I18nProvider } from "@/i18n/client";
import { LOCALES, LOCALE_META, isLocale, type Locale } from "@/i18n/config";
import { loadDict } from "@/i18n/dictionaries";
import { getBranding } from "@/server/branding";
import { getThemeId } from "@/server/theme";
import "../globals.css";

const plex = IBM_Plex_Sans_Thai({
  variable: "--font-plex",
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});
// Script fonts for Lao, Burmese, and Khmer. Each page only applies (and downloads) its own.
const lao = Noto_Sans_Lao({ variable: "--font-script", subsets: ["lao"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const myanmar = Noto_Sans_Myanmar({ variable: "--font-script", subsets: ["myanmar"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const khmer = Noto_Sans_Khmer({ variable: "--font-script", subsets: ["khmer"], weight: ["400", "500", "600", "700"], display: "swap", preload: false });
const SCRIPT_FONT: Partial<Record<Locale, string>> = { lo: lao.variable, my: myanmar.variable, km: khmer.variable };

// Every language is prerendered. Cache Components has no `dynamicParams = false`; the proxy only
// rewrites to supported languages, and the layout below 404s anything else.
export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

// This layout must know the language before anything renders (`<html lang>`, the script font), so
// it cannot offer a language-less App Shell. Entering it from another language is always a full page
// load anyway (the switcher reloads). `false` lets it block there; navigations between pages of
// one language are still validated in development, and `next build` still enforces static shells.
export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await rootLang();
  if (!isLocale(lang)) return {};
  const [dict, branding] = await Promise.all([loadDict(lang), getBranding()]);
  const t = applyBranding(dict, branding, lang);
  return {
    metadataBase: new URL(BRAND.siteUrl),
    title: { default: `${t.common.brand} · ${t.meta.tagline}`, template: `%s · ${t.common.brand}` },
    description: t.meta.description,
    applicationName: t.common.brand,
    appleWebApp: { capable: true, title: t.common.brand, statusBarStyle: "default" },
    formatDetection: { telephone: false },
    ...(branding.share ? { openGraph: { type: "website", images: [`/media/${branding.share}`] } } : {}),
    alternates: { languages: Object.fromEntries(LOCALES.map((l) => [LOCALE_META[l].htmlLang, `/${l}`])) },
  };
}

export const viewport: Viewport = {
  themeColor: "white",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  const lang = await rootLang();
  if (!isLocale(lang)) notFound();
  const [dict, theme, branding] = await Promise.all([loadDict(lang), getThemeId(), getBranding()]);
  const t = applyBranding(dict, branding, lang);
  // Client Components get the member-facing namespaces; the back office adds its own.
  const clientDict = { common: t.common, lotto: t.lotto, site: t.site };
  return (
    <html lang={LOCALE_META[lang].htmlLang} data-theme={theme} className={`${plex.variable} ${SCRIPT_FONT[lang] ?? ""} antialiased`}>
      <body className="bg-canvas text-ink">
        <ArtDefs />
        <I18nProvider lang={lang} t={clientDict}>
          <ToastProvider>
            {children}
            <OpenInBrowser />
          </ToastProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
