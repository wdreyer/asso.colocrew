"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection,

  getDocs,
  orderBy,
  query,

} from "firebase/firestore";
import { useRouter } from "next/navigation";
import Badge from "@/src/components/dashboard/ui/Badge";
import { useToast } from "@/src/contexts/ToastContext";
import { db } from "@/src/lib/firebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { formatPriceRange, resolveSejourPriceRange } from "@/src/lib/pricing";
import { useAuth } from "@/src/contexts/AuthContext";
import { isDatedStaySession, stayInOperations, stayVisibility as getVisibility } from "@/src/lib/stayLifecycle";
import StayLifecycleDialog, { changeStayLifecycle } from "./StayLifecycleDialog";
import { formatStayDate } from "@/src/lib/stayDates";

function firstDate(item) {
  const dates = (Array.isArray(item?.dates) ? item.dates : []).filter(isDatedStaySession);
  if (!dates.length) return null;
  const sorted = [...dates].sort((a, b) =>
    String(a.startDate).localeCompare(String(b.startDate)),
  );
  return sorted[0]?.startDate
    ? formatStayDate(sorted[0].startDate, { day: "numeric", month: "short", year: "numeric" })
    : null;
}

function visibilityBadge(visibility) {
  if (visibility === "online") return { label: "En ligne", variant: "success" };
  if (visibility === "draft") return { label: "Brouillon", variant: "neutral" };
  if (visibility === "offline") return { label: "Hors ligne", variant: "warning" };
  return { label: "Archivé", variant: "neutral" };
}


function adminPriceLabel(sejour) {
  const range = resolveSejourPriceRange(sejour);
  if (!(range.min > 0 || range.max > 0)) return "";
  if (range.min === range.max) return `a partir de ${formatPriceRange(range)}`;
  return formatPriceRange(range);
}

export default function Sejours() {
  const router = useRouter();
  const { showToast } = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [lifecycle, setLifecycle] = useState(null);
  const { isAdmin, sections } = useAuth();
  const canRemoveProduction = isAdmin || sections.includes("production");

  const load = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, COLLECTIONS.SEJOURS), orderBy("name", "asc")),
      );
      setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch {
      showToast("Erreur de chargement des séjours", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const change = async (item, action, options = {}) => {
    await changeStayLifecycle({ action, stayId: item.id, ...options });
    setLifecycle(null);
    await load();
    showToast({ publish: "Séjour mis en ligne", archive: "Séjour archivé", restore: "Fiche restaurée", offline: "Séjour mis hors ligne" }[action], "success");
  };

  const actionFor = (event, item, action) => {
    event.stopPropagation();
    if (action === "publish" || action === "archive") {
      setLifecycle({ action, stay: item, name: item.name, linked: Boolean(item.productionPlanId || item.productionSnapshot?.plan?.id), canRemoveProduction });
      return;
    }
    change(item, action).catch((error) => showToast(error.message, "error"));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((x) =>
      `${x.name || ""} ${x.environment || ""} ${x.heroSubtitle || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [items, search]);

  const online = filtered.filter((x) => getVisibility(x) === "online");
  const offline = filtered.filter((x) => getVisibility(x) === "offline");
  const drafts = filtered.filter((x) => getVisibility(x) === "draft");
  const archived = filtered.filter((x) => getVisibility(x) === "archived");

  const SejourGrid = ({ title, list, emptyMsg }) => (
    <section className="dash-section">
      <div className="dash-section-head">
        <h2>{title}</h2>
        <span
          style={{
            fontSize: 13,
            color: "var(--dash-muted)",
            background: "#f0ebf8",
            padding: "2px 10px",
            borderRadius: 999,
            fontWeight: 600,
          }}
        >
          {list.length}
        </span>
      </div>
      {list.length === 0 ? (
        <p className="dash-muted" style={{ fontSize: 13 }}>
          {emptyMsg}
        </p>
      ) : (
        <div className="dash-sejour-grid">
          {list.map((sejour) => {
            const visibility = getVisibility(sejour);
            const badge = visibilityBadge(visibility);

            return (
              <article
                key={sejour.id}
                className="dash-sejour-card"
                onClick={() => router.push(`/dashboard/sejours/${sejour.id}`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) =>
                  e.key === "Enter" && router.push(`/dashboard/sejours/${sejour.id}`)
                }
              >
                <img
                  className="dash-sejour-card-img"
                  src={sejour.heroImage || "/load.png"}
                  alt={sejour.name || "Séjour"}
                  loading="lazy"
                />
                <div className="dash-sejour-card-body">
                  <h3 className="dash-sejour-card-title">{sejour.name || "Sans titre"}</h3>
                  {sejour.heroSubtitle ? (
                    <p className="dash-sejour-card-sub">{sejour.heroSubtitle}</p>
                  ) : null}
                  <div className="dash-sejour-card-meta">
                    <Badge label={badge.label} variant={badge.variant} />
                    {stayInOperations(sejour) && <Badge label="En préparation opérationnelle" variant="info" />}
                    {sejour.environment ? (
                      <Badge label={sejour.environment} variant="info" />
                    ) : null}
                    {adminPriceLabel(sejour) ? (
                      <span style={{ fontSize: 12, color: "var(--dash-muted)", fontWeight: 600 }}>
                        {adminPriceLabel(sejour)}
                      </span>
                    ) : null}
                    {firstDate(sejour) ? (
                      <span style={{ fontSize: 12, color: "var(--dash-muted)" }}>
                        {firstDate(sejour)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="dash-sejour-card-footer">
                  <button
                    type="button"
                    className="dash-btn dash-btn-primary"
                    style={{ flex: 1, justifyContent: "center" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      router.push(`/dashboard/sejours/${sejour.id}`);
                    }}
                  >
                    Éditer
                  </button>
                  {visibility === "archived" ? (
                    <button type="button" className="dash-btn" onClick={(event) => actionFor(event, sejour, "restore")}>Restaurer la fiche</button>
                  ) : (
                    <>
                      <button type="button" className="dash-btn" onClick={(event) => actionFor(event, sejour, visibility === "online" ? "offline" : "publish")}>
                        {visibility === "online" ? "Hors ligne" : "Mettre en ligne"}
                      </button>
                      <button type="button" className="dash-btn" onClick={(event) => actionFor(event, sejour, "archive")}>Archiver</button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="dash-page">
      {lifecycle && <StayLifecycleDialog request={lifecycle} onClose={() => setLifecycle(null)} onConfirm={(options) => change(lifecycle.stay, lifecycle.action, options)} />}
      <header className="dash-page-header dash-page-header-row">
        <div>
          <h1>Séjours en vente</h1>
          <p>Prépare les brouillons et gère la mise en ligne des séjours.</p>
        </div>
        <div className="dash-row-actions">
          <button type="button" className="dash-btn" onClick={load}>
            Actualiser
          </button>
          <button
            type="button"
            className="dash-btn dash-btn-primary"
            onClick={() => router.push("/dashboard/sejours/new")}
          >
            + Nouveau brouillon
          </button>
        </div>
      </header>

      <input
        className="dash-input"
        style={{ maxWidth: 420 }}
        placeholder="Rechercher un séjour en vente…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {loading ? (
        <div className="dash-sejour-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              style={{
                background: "#fff",
                borderRadius: 14,
                overflow: "hidden",
                boxShadow: "var(--dash-shadow)",
              }}
            >
              <div className="dash-skeleton-line" style={{ height: 160, borderRadius: 0 }} />
              <div style={{ padding: 14, display: "grid", gap: 8 }}>
                <div className="dash-skeleton-line" style={{ height: 16 }} />
                <div className="dash-skeleton-line short" style={{ height: 12 }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <SejourGrid
            title="Brouillons"
            list={drafts}
            emptyMsg="Aucun brouillon."
          />
          <SejourGrid
            title="Séjours en ligne"
            list={online}
            emptyMsg="Aucun séjour en ligne."
          />
          <SejourGrid
            title="Séjours hors ligne"
            list={offline}
            emptyMsg="Aucun séjour hors ligne."
          />
          <SejourGrid
            title="Séjours archivés"
            list={archived}
            emptyMsg="Aucun séjour archivé."
          />
        </>
      )}
    </div>
  );
}
