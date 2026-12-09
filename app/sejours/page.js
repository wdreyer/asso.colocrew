import JsonLd from "@/app/components/seo/JsonLd";
import { SITE_URL, getAllSejours, getPublicSejours } from "@/src/lib/publicFirestore";
import { sejourPath } from "@/src/lib/sejourUrls";
import SejoursListClient from "./SejoursListClient";

export const revalidate = 300;

export const metadata = {
  title: "Nos séjours 2027 · colonies de vacances 11-17 ans",
  description:
    "Tous les séjours ColoCrew de la saison 2027 : ski en février, surf et eaux vives l'été, avec un projet artistique. Dates, prix selon le quotient familial, aides CAF et VACAF.",
  alternates: { canonical: "/sejours" },
  openGraph: { url: "/sejours", title: "Les séjours ColoCrew 2027" },
};

export default async function SejoursPage() {
  const [all, online] = await Promise.all([getAllSejours(), getPublicSejours()]);
  const list = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Séjours ColoCrew",
    itemListElement: online.map((sejour, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: sejour.name,
      url: SITE_URL + sejourPath(sejour),
    })),
  };
  return (
    <>
      {online.length > 0 && <JsonLd data={list} />}
      <SejoursListClient initialSejours={all ? online : null} />
    </>
  );
}
