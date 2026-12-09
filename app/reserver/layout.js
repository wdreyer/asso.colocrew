// Le formulaire de réservation reprend les séjours déjà présentés ailleurs : pas besoin de l'indexer.
export const metadata = {
  title: "Réserver un séjour",
  description: "Inscription en ligne à un séjour ColoCrew : choix de la session, du transport et paiement.",
  robots: { index: false, follow: true },
};

export default function Layout({ children }) {
  return children;
}
