import { notFound } from "next/navigation";
import JsonLd from "@/app/components/seo/JsonLd";
import { SITE_URL, absoluteUrl, getPageByPath, plainText } from "@/src/lib/publicFirestore";
import { cleanCmsHtml } from "@/src/lib/cmsHtml";
import CmsSlugClient from "./CmsSlugClient";

export const revalidate = 300;

async function loadPage(params) {
  const { slug } = await params;
  const clean = String(slug || "").trim().toLowerCase();
  if (!clean) return { path: "/", page: null };
  const path = "/" + clean;
  const page = await getPageByPath(path);
  return { path, page: page === null ? await getPageByPath("/blog/" + clean) : page };
}

function titleOf(page, path) {
  return String(page?.seoTitle || page?.nom || "").trim()
    || path.slice(1).replace(/-/g, " ").replace(/^\w/, (char) => char.toUpperCase());
}

export async function generateMetadata({ params }) {
  const { path, page } = await loadPage(params);
  if (page === undefined) return {};
  if (!page) return { title: "Page introuvable", robots: { index: false } };
  const title = titleOf(page, path);
  const description = String(page.seoDescription || page.subtitle || "").trim() || plainText(page.body);
  const image = String(page.heroImage || "").trim();
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "article",
      title,
      description,
      url: path,
      ...(image ? { images: [{ url: absoluteUrl(image) }] } : {}),
      ...(page.updatedAt ? { modifiedTime: page.updatedAt } : {}),
    },
  };
}

export default async function CmsSlugPage({ params }) {
  const { path, page } = await loadPage(params);
  // Firestore ne répond pas : la page se charge dans le navigateur, comme avant.
  if (page === undefined) return <CmsSlugClient />;
  if (!page) notFound();
  const structured = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: titleOf(page, path),
    url: SITE_URL + path,
    inLanguage: "fr-FR",
    ...(page.updatedAt ? { dateModified: page.updatedAt } : {}),
    isPartOf: { "@id": SITE_URL + "/#site" },
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Accueil", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: titleOf(page, path), item: SITE_URL + path },
      ],
    },
  };
  return (
    <>
      <JsonLd data={structured} />
      <CmsSlugClient initialPage={page ? { ...page, body: cleanCmsHtml(page.body) } : page} />
    </>
  );
}
