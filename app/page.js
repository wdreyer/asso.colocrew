import Home2026 from "./components/homepage/Home2026";
import { getAllSejours, getPublishedPages } from "@/src/lib/publicFirestore";

export const revalidate = 300;

export const metadata = {
  alternates: { canonical: "/" },
};

export default async function Home() {
  // Lu sur le serveur : textes du dashboard et séjours sont dans la page dès son arrivée.
  const [pages, sejours] = await Promise.all([getPublishedPages(), getAllSejours()]);
  return (
    <div className="min-h-screen">
      <Home2026 initialPages={pages} initialSejours={sejours} />
    </div>
  );
}
