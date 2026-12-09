import CmsPage, { cmsMetadata } from "../components/layout/CmsPage";

export const revalidate = 300;

export function generateMetadata() {
  return cmsMetadata("/qui-sommes-nous", {
    title: "Qui sommes-nous ?",
    description: "ColoCrew, association d'éducation populaire : des colos sportives et artistiques en petits groupes pour les 11-17 ans. Notre projet et notre équipe.",
  });
}

export default function QuiSommesNousPage() {
  return (
    <CmsPage
      path="/qui-sommes-nous"
      fallbackTitle="Qui sommes-nous ?"
      fallbackSubtitle=""
      fallbackHeroImage=""
      eyebrow="À propos"
      contentMaxClass="max-w-7xl"
      articleMaxWidth="1040px"
    />
  );
}

