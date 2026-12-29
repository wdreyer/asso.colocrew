import './globals.css';
import "easymde/dist/easymde.min.css";
import Header from "./components/layout/Header";
import Footer from "./components/layout/Footer";
import SiteChrome from "./components/layout/SiteChrome";
import ScrollToTop from "./components/layout/ScrollToTop";
import Tracking from "./components/layout/Tracking";
import CookieBanner from "./components/layout/CookieBanner";
import ChristmasOffer from "./components/layout/ChristmasOffer";
import JsonLd from "./components/seo/JsonLd";
import { SITE_URL } from "@/src/lib/publicFirestore";
import { CONSENT_DEFAULT_SCRIPT } from "@/src/lib/consent";

const DESCRIPTION =
  "Colonies de vacances pour les 11-17 ans : ski, surf, eaux vives et projet artistique, en petits groupes. Association d'éducation populaire, aides CAF et VACAF acceptées.";

// Chaque page donne son titre (« Ski Camp Evasion | ColoCrew ») et sa propre adresse canonique.
export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "ColoCrew · Colonies de vacances sportives et artistiques pour les 11-17 ans",
    template: "%s | ColoCrew",
  },
  description: DESCRIPTION,
  applicationName: "ColoCrew",
  keywords: [
    "colonie de vacances", "colo ado", "séjour ski ado", "surf camp", "colo 11-17 ans",
    "séjour artistique", "colo VACAF", "Pass Colo", "éducation populaire",
  ],
  authors: [{ name: "ColoCrew" }],
  icons: { icon: "/favicon.ico", apple: "/LogoColoCrew.png" },
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "ColoCrew",
    title: "ColoCrew · Colonies de vacances sportives et artistiques",
    description: DESCRIPTION,
    url: SITE_URL,
    images: [{ url: "/images/ski-hero-poster.jpg", width: 960, height: 540, alt: "Jeunes au ski avec ColoCrew" }],
  },
  twitter: { card: "summary_large_image" },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large" } },
  formatDetection: { telephone: false, address: false, email: false },
};

const ORGANIZATION = {
  "@context": "https://schema.org",
  "@type": "EducationalOrganization",
  "@id": SITE_URL + "/#organisation",
  name: "ColoCrew",
  alternateName: "Association ColoCrew",
  url: SITE_URL,
  logo: SITE_URL + "/LogoColoCrew.png",
  image: SITE_URL + "/images/ski-hero-poster.jpg",
  description: DESCRIPTION,
  email: "info@colocrew.com",
  telephone: "+33184210230",
  address: {
    "@type": "PostalAddress",
    streetAddress: "1 rue Magenta",
    postalCode: "93500",
    addressLocality: "Pantin",
    addressCountry: "FR",
  },
  sameAs: [
    "https://www.instagram.com/_colocrew/",
    "https://www.linkedin.com/company/colocrew",
  ],
};

const WEBSITE = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": SITE_URL + "/#site",
  name: "ColoCrew",
  url: SITE_URL,
  inLanguage: "fr-FR",
  publisher: { "@id": SITE_URL + "/#organisation" },
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr">
      <head>
        {/* Consent Mode v2 : tout refusé avant toute balise ; Tracking ne charge rien sans accord. */}
        <script id="consent-default" dangerouslySetInnerHTML={{ __html: CONSENT_DEFAULT_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@500;600;700;800&family=Manrope:wght@400;500;600;700;800&display=swap"
        />
        <JsonLd data={ORGANIZATION} />
        <JsonLd data={WEBSITE} />
      </head>
      <body className="font-body overflow-x-hidden">
        <Tracking />
        <ScrollToTop />
        <SiteChrome header={<Header />} footer={<Footer />}>{children}</SiteChrome>
        <ChristmasOffer />
        <CookieBanner />
      </body>
    </html>
  );
}
