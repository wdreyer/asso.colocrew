import { redirect } from "next/navigation";

// Ancienne page protégée par un mot de passe partagé : remplacée par le tableau de bord.
export default function LegacyUploadSejourPage() {
  redirect("/dashboard/sejours");
}
