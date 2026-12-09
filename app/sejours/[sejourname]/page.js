import { notFound, permanentRedirect } from "next/navigation";
import JsonLd from "@/app/components/seo/JsonLd";
import { isSessionFull, upcomingSessions } from "@/src/lib/availability";
import { SITE_URL, absoluteUrl, getSejourByPath, plainText } from "@/src/lib/publicFirestore";
import { sejourPath, sejourSlug } from "@/src/lib/sejourUrls";
import SejourPageClient from "./SejourPageClient";

export const revalidate = 300;

async function loadSejour(params) {
  const { sejourname } = await params;
  const wanted = decodeURIComponent(String(sejourname || ""));
  return { wanted, sejour: await getSejourByPath(wanted) };
}

/** "11-13 ans", "14-17 ans" → "11-17 ans". */
function agesRange(groups) {
  const numbers = (Array.isArray(groups) ? groups : []).flatMap((group) => String(group).match(/\d+/g) || []).map(Number);
  return numbers.length ? `${Math.min(...numbers)}-${Math.max(...numbers)} ans` : "";
}

const day = (value) => String(value || "").slice(0, 10);

function datesLabel(sessions) {
  const format = (value, options) => new Date(day(value) + "T12:00:00Z").toLocaleDateString("fr-FR", { timeZone: "UTC", ...options });
  const first = sessions.find((session) => typeof session === "object" && day(session.startDate));
  if (!first) return "";
  if (sessions.length > 1) return "dès le " + format(first.startDate, { day: "numeric", month: "long", year: "numeric" });
  return day(first.endDate)
    ? `du ${format(first.startDate, { day: "numeric", month: "long" })} au ${format(first.endDate, { day: "numeric", month: "long", year: "numeric" })}`
    : "le " + format(first.startDate, { day: "numeric", month: "long", year: "numeric" });
}

function describe(sejour) {
  const sessions = upcomingSessions(sejour.dates);
  const facts = [sejour.location, datesLabel(sessions), agesRange(sejour.ageGroups)].filter(Boolean).join(", ");
  const intro = plainText(sejour.heroSubtitle || sejour.summarySubsections?.[0]?.text || "", 150)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}️]/gu, "").trim();
  return plainText([intro, facts].filter(Boolean).join(" · "), 160);
}

export async function generateMetadata({ params }) {
  const { sejour } = await loadSejour(params);
  if (!sejour) return { title: "Séjour", robots: { index: false } };
  const ages = agesRange(sejour.ageGroups);
  const title = `${sejour.name} · colonie de vacances${ages ? " " + ages : ""}`;
  const description = describe(sejour);
  const path = sejourPath(sejour);
  const image = sejour.heroImage || sejour.galleryImages?.[0]?.url || "/images/ski-hero-poster.jpg";
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", title, description, url: path, images: [{ url: absoluteUrl(image), alt: sejour.name }] },
    twitter: { card: "summary_large_image", title, description, images: [absoluteUrl(image)] },
  };
}

function structuredData(sejour) {
  const url = SITE_URL + sejourPath(sejour);
  const image = absoluteUrl(sejour.heroImage || "/images/ski-hero-poster.jpg");
  const description = describe(sejour);
  const ages = agesRange(sejour.ageGroups);
  const events = upcomingSessions(sejour.dates)
    .filter((session) => typeof session === "object" && day(session.startDate))
    .map((session) => {
      const low = Number(session.priceMin || sejour.priceMin || session.basePrice || 0);
      const high = Number(session.priceMax || sejour.priceMax || low);
      return {
        "@context": "https://schema.org",
        "@type": "Event",
        name: sejour.name,
        description,
        url,
        image: [image],
        startDate: day(session.startDate),
        ...(day(session.endDate) ? { endDate: day(session.endDate) } : {}),
        eventStatus: "https://schema.org/EventScheduled",
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        ...(ages ? { typicalAgeRange: ages.replace(" ans", "") } : {}),
        location: {
          "@type": "Place",
          name: sejour.location || sejour.name,
          address: { "@type": "PostalAddress", streetAddress: sejour.location || "", addressCountry: "FR" },
        },
        organizer: { "@type": "Organization", "@id": SITE_URL + "/#organisation", name: "ColoCrew", url: SITE_URL },
        ...(low > 0 ? {
          offers: {
            "@type": "AggregateOffer",
            priceCurrency: "EUR",
            lowPrice: low,
            highPrice: Math.max(high, low),
            availability: isSessionFull(session) ? "https://schema.org/SoldOut" : "https://schema.org/InStock",
            url,
          },
        } : {}),
      };
    });
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Accueil", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Séjours", item: SITE_URL + "/sejours" },
      { "@type": "ListItem", position: 3, name: sejour.name, item: url },
    ],
  };
  return [breadcrumb, ...events];
}

export default async function SejourPage({ params }) {
  const { wanted, sejour } = await loadSejour(params);
  // Firestore ne répond pas : la page se charge dans le navigateur, comme avant.
  if (sejour === undefined) return <SejourPageClient />;
  if (!sejour) notFound();
  // Ancien lien (identifiant de la fiche, nom écrit autrement) : redirection définitive.
  if (wanted !== sejourSlug(sejour)) permanentRedirect(sejourPath(sejour));
  return (
    <>
      {structuredData(sejour).map((data, index) => <JsonLd key={index} data={data} />)}
      <SejourPageClient key={sejour.id} initialSejour={sejour} />
    </>
  );
}
