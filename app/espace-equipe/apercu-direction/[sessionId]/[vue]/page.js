"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useDirectionPreview } from "@/src/components/espace/DirectionPreview";
import { DIRECTION_VIEWS, DirectionSessionResource } from "@/src/components/espace/DirectionSessionPages";
import { EmptyState } from "@/src/components/espace/ui";

export default function DirectionPreviewResource() {
  const { vue } = useParams();
  const { session, base } = useDirectionPreview();
  if (!DIRECTION_VIEWS[vue]) return <EmptyState title="Page introuvable"><Link href={base} className="font-bold underline">Revenir au séjour</Link></EmptyState>;
  return <DirectionSessionResource session={session} vue={vue} base={base} query="apercu=direction" nav={false} />;
}
