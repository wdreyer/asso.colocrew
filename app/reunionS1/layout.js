// Page de service (équipe, familles déjà inscrites) : hors des moteurs de recherche.
export const metadata = {
  title: "Documents de réunion",
  robots: { index: false, follow: false },
};

export default function Layout({ children }) {
  return children;
}
