import { SITE_URL } from "@/src/lib/publicFirestore";

export default function robots() {
  return {
    rules: [{
      userAgent: "*",
      allow: "/",
      // Espaces privés, pages de service et dossiers des familles.
      disallow: ["/dashboard", "/espace-equipe", "/api/", "/reservation/", "/admin", "/editpdf", "/desinscription"],
    }],
    sitemap: SITE_URL + "/sitemap.xml",
    host: SITE_URL,
  };
}
