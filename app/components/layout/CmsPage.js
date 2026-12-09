import StaticPageFirebase from "./StaticPageFirebase";
import { absoluteUrl, getPageByPath, plainText } from "@/src/lib/publicFirestore";

/**
 * Page fixe dont le contenu peut venir du dashboard (collection « pages ») : lue sur le serveur,
 * pour que le texte soit dans la page envoyée aux moteurs de recherche.
 */
export default async function CmsPage({ path, ...props }) {
  const page = await getPageByPath(path);
  return <StaticPageFirebase path={path} initialPage={page || null} {...props} />;
}

/** Titre, description et adresse canonique d'une page fixe. */
export async function cmsMetadata(path, { title, description }) {
  const page = await getPageByPath(path);
  const resolvedTitle = String(page?.seoTitle || page?.nom || "").trim() || title;
  const body = page?.useFirebaseBody ? plainText(page?.body) : "";
  const resolvedDescription = String(page?.seoDescription || page?.subtitle || "").trim() || description || body;
  const image = String(page?.heroImage || "").trim();
  return {
    title: resolvedTitle,
    description: resolvedDescription,
    alternates: { canonical: path },
    openGraph: {
      title: resolvedTitle,
      description: resolvedDescription,
      url: path,
      ...(image ? { images: [{ url: absoluteUrl(image) }] } : {}),
    },
  };
}
