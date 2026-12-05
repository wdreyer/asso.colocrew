"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/src/lib/firebase";
import { COLLECTIONS } from "@/src/lib/firebaseCollections";
import { buildSessionCatalog } from "./sessionCatalog";

export { assignSessionIds, buildSessionCatalog, formatDateRange, parseSessionId, sejourCode, sessionIdFor, sessionIdOf, travelDaysFor } from "./sessionCatalog";

/**
 * Live session catalog. Pass a season to keep only its sessions; omit it to get every season
 * (archives, staff history).
 */
export function useSessionCatalog(season) {
  const [sejours, setSejours] = useState(null);

  useEffect(() => onSnapshot(
    collection(db, COLLECTIONS.SEJOURS),
    (snapshot) => setSejours(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }))),
    () => setSejours([]),
  ), []);

  return useMemo(() => {
    if (!sejours) return { loading: true, sejours: [], sessions: [], byId: new Map() };
    const all = buildSessionCatalog(sejours);
    const sessions = season ? all.filter((session) => session.season === String(season)) : all;
    return { loading: false, sejours, sessions, byId: new Map(all.map((session) => [session.id, session])) };
  }, [sejours, season]);
}
