"use client";

import Link from "next/link";
import { useAuth } from "@/src/contexts/AuthContext";
import { DASHBOARD_GROUPS, canOpenDashboardItem } from "@/src/lib/dashboardAccess";

export default function DashboardAreas() {
  const { isAdmin, sections } = useAuth();

  return (
    <div className="dash-areas">
      {DASHBOARD_GROUPS.map(({ id, group, items }) => {
        const visible = items.filter((item) => canOpenDashboardItem(item, isAdmin, sections));
        if (!visible.length) return null;

        return (
          <section className="dash-area" key={id} aria-labelledby={`dash-area-${id}`}>
            <h2 id={`dash-area-${id}`}>{group}</h2>
            <ul>
              {visible.map((item) => (
                <li key={item.href}><Link href={item.href}>{item.label}</Link></li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
