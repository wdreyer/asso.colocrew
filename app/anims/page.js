import CmsPage, { cmsMetadata } from "../components/layout/CmsPage";

export const revalidate = 300;

export function generateMetadata() {
  return cmsMetadata("/anims", {
    title: "Équipe et recrutement",
    description: "Rejoindre l'équipe ColoCrew : animateurs et animatrices BAFA, directions, bénévoles. Nos valeurs, la préparation des équipes et comment postuler.",
  });
}

export default function AnimsPage() {
  return (
    <CmsPage
      path="/anims"
      fallbackTitle="Équipe et recrutement"
      fallbackSubtitle=""
      fallbackHeroImage="/anims.jpg"
      eyebrow="L'équipe"
      contentMaxClass="max-w-7xl"
      articleMaxWidth="1040px"
    />
  );
}


