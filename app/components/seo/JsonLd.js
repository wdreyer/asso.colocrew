/** Données structurées schema.org, lues par Google pour enrichir les résultats. */
export default function JsonLd({ data }) {
  if (!data) return null;
  // « < » échappé : un texte saisi dans le dashboard ne peut pas fermer la balise script.
  const json = JSON.stringify(data).replace(/</g, "\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
