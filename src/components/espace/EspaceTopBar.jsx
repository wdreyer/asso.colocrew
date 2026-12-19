import Image from "next/image";
import Link from "next/link";

/**
 * Barre de l'espace équipe : l'espace est séparé du site public (ni son menu ni son pied de page),
 * avec sa propre identité sombre. `badge` s'ajoute au titre, `children` va à droite.
 */
export default function EspaceTopBar({ homeHref = "/espace-equipe", title = "Espace équipe", badge = null, children = null }) {
  return (
    <header className="sticky top-0 z-40 bg-[#24173D] text-white shadow-[0_8px_24px_rgba(36,23,61,0.18)]">
      <div className="mx-auto flex h-16 w-full max-w-4xl items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={homeHref} className="flex min-w-0 items-center gap-3">
            <Image src="/LogoColoCrew.png" alt="" width={40} height={40} className="size-10 shrink-0 rounded-full bg-white p-0.5" />
            <span className="min-w-0 leading-tight">
              <span className="block text-[0.65rem] font-extrabold uppercase tracking-[0.16em] text-[#efbfd7]">ColoCrew</span>
              <span className="block truncate font-bold">{title}</span>
            </span>
          </Link>
          {badge}
        </div>
        {children && <div className="flex shrink-0 items-center gap-3 text-sm">{children}</div>}
      </div>
    </header>
  );
}
