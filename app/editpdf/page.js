import EditPdfClient from "./EditPdfClient";

export const metadata = {
  title: "Éditeur PDF",
  robots: { index: false, follow: false },
};

export default function EditPdfPage() {
  return <EditPdfClient />;
}
