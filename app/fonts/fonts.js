import localFont from "next/font/local";

// Polices hébergées sur le site (aucun appel à Google Fonts). Fichiers variables, sous-ensemble latin
// (@fontsource-variable, licence OFL). next/font génère une police de secours aux mêmes dimensions,
// ce qui évite le décalage de mise en page au chargement.
export const baloo = localFont({
  src: "./baloo-2-latin-wght-normal.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  variable: "--font-baloo",
});

export const manrope = localFont({
  src: "./manrope-latin-wght-normal.woff2",
  weight: "200 800",
  style: "normal",
  display: "swap",
  variable: "--font-manrope",
});
