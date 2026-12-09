import CmsPage, { cmsMetadata } from "../components/layout/CmsPage";

export const revalidate = 300;

export function generateMetadata() {
  return cmsMetadata("/aide-financement", {
    title: "Aides et financement des colos",
    description: "Aides CAF et VACAF (AVE, Pass Colo), chèques ANCV, aides des départements et des CSE : comment réduire le prix d'une colo ColoCrew.",
  });
}

export default function AideFinancementPage() {
  return (
    <CmsPage
      path="/aide-financement"
      fallbackTitle="Aides & financement"
      fallbackSubtitle=""
      fallbackHeroImage=""
      eyebrow="Financement"
      contentMaxClass="max-w-7xl"
      articleMaxWidth="1040px"
    />
  );
}

