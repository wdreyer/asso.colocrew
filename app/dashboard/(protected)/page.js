"use client";

import DashboardAreas from "@/src/components/dashboard/DashboardAreas";
import Overview from "@/src/components/dashboard/Overview";
import { useAuth } from "@/src/contexts/AuthContext";

export default function DashboardHomePage() {
  const { isAdmin, sections } = useAuth();
  if (isAdmin || sections.includes("overview")) return <Overview />;

  return (
    <div className="dash-page">
      <header className="dash-page-header"><h1>Mes sections</h1></header>
      <DashboardAreas />
    </div>
  );
}
