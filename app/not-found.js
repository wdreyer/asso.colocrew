import Link from "next/link";

export const metadata = {
  title: "Page introuvable",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <section className="mx-auto max-w-2xl px-5 py-20 text-center text-[#24173D]">
      <p className="text-sm font-bold uppercase tracking-[0.14em] text-[#B8336A]">Erreur 404</p>
      <h1 className="font-title mt-2 text-4xl font-bold">Cette page n’existe pas (ou plus)</h1>
      <p className="mt-3 text-[#5b4d6b]">Le séjour ou la page que vous cherchez a peut-être changé d’adresse.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/sejours" className="rounded-full bg-[#B8336A] px-6 py-3 text-sm font-bold text-white hover:bg-[#9c2a59]">Voir les séjours</Link>
        <Link href="/" className="rounded-full border border-[#e0c9d6] px-6 py-3 text-sm font-bold hover:border-[#B8336A]">Accueil</Link>
      </div>
    </section>
  );
}
