"use client";

import dynamic from "next/dynamic";

// pdf.js et les canvas n'existent que dans le navigateur.
const PdfEditor = dynamic(() => import("@/src/components/pdfEditor/PdfEditor"), {
  ssr: false,
  loading: () => <div className="p-10 text-center text-sm text-slate-500">Chargement de l&apos;éditeur…</div>,
});

export default function EditPdfClient() {
  return <PdfEditor />;
}
