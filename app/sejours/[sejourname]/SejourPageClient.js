"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { collection, doc, getDocs, onSnapshot } from "firebase/firestore";
import { db } from "@/app/firebase";
import { buildFeedbackData } from "@/src/lib/publicFeedback";
import { resolveSejourPriceRange } from "@/src/lib/pricing";
import { firstBookableSession, isHiddenSejour, isPublicBookableSession, isSessionFull, upcomingSessions } from "@/src/lib/availability";
import { findSejourByPath, sejourPath } from "@/src/lib/sejourUrls";

import GenericSejour from "@/app/components/sejour/GenericSejour";
import SejourTabs from "@/app/components/sejour/SejourTabs";
import SejourSections from "@/app/components/sejour/SejourSections";
import BottomReservationBar from "@/app/components/sejour/BottomReservationBar";
import Spinner from "@/app/components/layout/Spinner";

const SUR_PLACE_LABEL = "Sur place";

function normalizeCityName(value) {
  return String(value || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isSurPlace(value) {
  return normalizeCityName(value) === "sur place";
}

function findStationByName(stations, cityName) {
  const target = normalizeCityName(cityName);
  if (!target) return null;
  return (Array.isArray(stations) ? stations : []).find(
    (station) => normalizeCityName(station?.name) === target,
  ) || null;
}

function prepareSejour(id, rawData) {
  return { id, ...rawData, dates: upcomingSessions(rawData?.dates) };
}

/** Session, prix et tranche d'âge proposés à l'ouverture de la page. */
function defaultSelection(data) {
  const selection = {
    startDate: "",
    endDate: "",
    priceRange: resolveSejourPriceRange(data),
    ageGroup: Array.isArray(data.ageGroups) && data.ageGroups.length > 0 ? data.ageGroups[0] : "",
  };
  if (!Array.isArray(data.dates) || data.dates.length === 0) return selection;
  let option = firstBookableSession(data.dates);
  if (data?.promotion?.active && data.promotion.startDate) {
    const promoStart = String(data.promotion.startDate).slice(0, 10);
    const promoEntry = data.dates.find(
      (d) => typeof d === "object" && String(d.startDate || "").slice(0, 10) === promoStart
    );
    if (promoEntry && !isSessionFull(promoEntry)) option = promoEntry;
  }
  if (option && typeof option === "object") {
    selection.startDate = option.startDate || "";
    selection.endDate = option.endDate || "";
    selection.priceRange = resolveSejourPriceRange(data, option.startDate);
  } else if (option) {
    selection.startDate = option;
    selection.priceRange = resolveSejourPriceRange(data, option);
  }
  return selection;
}

/**
 * Page d'un séjour. `initialSejour` vient du serveur : la page arrive remplie (Google la lit telle
 * quelle), puis Firestore la tient à jour en direct.
 */
export default function SejourPageClient({ initialSejour = null }) {
  const { sejourname } = useParams();
  const router = useRouter();
  // Ancienne mise en page à onglets, gardée sous la main : ?mise-en-page=onglets
  const [useTabsLayout, setUseTabsLayout] = useState(false);
  useEffect(() => {
    setUseTabsLayout(new URLSearchParams(window.location.search).get("mise-en-page") === "onglets");
  }, []);
  const SejourContent = useTabsLayout ? SejourTabs : SejourSections;
  const [initial] = useState(() => (initialSejour ? defaultSelection(prepareSejour(initialSejour.id, initialSejour)) : null));

  const [sejour, setSejour] = useState(() => (initialSejour ? prepareSejour(initialSejour.id, initialSejour) : null));
  const [sejourId, setSejourId] = useState(initialSejour?.id || "");
  const [unavailable, setUnavailable] = useState(false);

  const [selectedStartDate, setSelectedStartDate] = useState(initial?.startDate || "");
  const [selectedEndDate, setSelectedEndDate] = useState(initial?.endDate || "");
  const [selectedAgeGroup, setSelectedAgeGroup] = useState(initial?.ageGroup || "11-13");

  const [isRoundTrip, setIsRoundTrip] = useState(false);
  const [selectedDepartureCity, setSelectedDepartureCity] = useState(SUR_PLACE_LABEL);
  const [selectedReturnCity, setSelectedReturnCity] = useState(SUR_PLACE_LABEL);

  const [basePriceRange, setBasePriceRange] = useState(initial?.priceRange || { min: 0, max: 0 });
  const [transportPrice, setTransportPrice] = useState(0);
  const [feedback, setFeedback] = useState(() => buildFeedbackData([]));

  // Sans données du serveur, l'adresse est résolue ici : nom lisible ou, pour les anciens liens, identifiant.
  useEffect(() => {
    if (!sejourname || initialSejour) return undefined;
    let cancelled = false;
    getDocs(collection(db, "sejours"))
      .then((snapshot) => {
        if (cancelled) return;
        const found = findSejourByPath(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })), decodeURIComponent(sejourname));
        if (found) setSejourId(found.id);
        else { setSejour(null); setUnavailable(true); }
      })
      .catch(() => { if (!cancelled) setUnavailable(true); });
    return () => { cancelled = true; };
  }, [sejourname, initialSejour]);

  // Un ancien lien (identifiant, ancien nom) est remplacé par l'adresse actuelle du séjour.
  useEffect(() => {
    if (!sejour) return;
    const path = sejourPath(sejour);
    if (window.location.pathname !== path) router.replace(path + window.location.search + window.location.hash, { scroll: false });
  }, [sejour, router]);

  useEffect(() => {
    if (!sejourId) return undefined;

    const docRef = doc(db, "sejours", sejourId);
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        const rawData = docSnap.data();
        if (!docSnap.exists() || isHiddenSejour(rawData)) {
          setSejour(null);
          setUnavailable(true);
          return;
        }
        setUnavailable(false);
        const data = prepareSejour(docSnap.id, rawData);
        setSejour(data);
        const selection = defaultSelection(data);
        setSelectedStartDate(selection.startDate);
        setSelectedEndDate(selection.endDate);
        setBasePriceRange(selection.priceRange);
        if (selection.ageGroup) setSelectedAgeGroup(selection.ageGroup);
        setSelectedDepartureCity(SUR_PLACE_LABEL);
        setSelectedReturnCity(SUR_PLACE_LABEL);
      },
      () => {
        setSejour(null);
        setUnavailable(true);
      },
    );

    return () => unsubscribe();
  }, [sejourId]);

  const sejourLabel = sejour?.name || "";
  useEffect(() => {
    if (!sejourId || !sejourLabel) return undefined;
    let cancelled = false;
    // Les questionnaires bruts sont réservés à l'équipe : le serveur ne renvoie que les avis publics.
    const params = new URLSearchParams({ sejour: sejourId, nom: sejourLabel });
    fetch(`/api/retours?${params}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data) => { if (!cancelled) setFeedback(data); })
      .catch((error) => {
        console.error("Erreur chargement retours séjour:", error);
        if (!cancelled) setFeedback(buildFeedbackData([]));
      });
    return () => { cancelled = true; };
  }, [sejourLabel, sejourId]);

  useEffect(() => {
    if (!sejour?.stations) {
      setTransportPrice(0);
      return;
    }

    if (isSurPlace(selectedDepartureCity) && (!isRoundTrip || isSurPlace(selectedReturnCity))) {
      setTransportPrice(0);
      return;
    }

    if (!isRoundTrip) {
      const station = findStationByName(sejour.stations, selectedDepartureCity);
      setTransportPrice(station ? station.priceExtra : 0);
      return;
    }

    if (normalizeCityName(selectedDepartureCity) === normalizeCityName(selectedReturnCity)) {
      if (isSurPlace(selectedDepartureCity)) {
        setTransportPrice(0);
        return;
      }
      const station = findStationByName(sejour.stations, selectedDepartureCity);
      setTransportPrice(station ? station.priceExtra : 0);
      return;
    }

    const dep = findStationByName(sejour.stations, selectedDepartureCity);
    const ret = findStationByName(sejour.stations, selectedReturnCity);
    const depPrice = dep?.priceExtra || 0;
    const retPrice = ret?.priceExtra || 0;
    setTransportPrice(depPrice / 2 + retPrice / 2);
  }, [isRoundTrip, selectedDepartureCity, selectedReturnCity, sejour]);

  const handleDateChange = (event) => {
    if (!sejour) return;

    const chosenStartDate = event.target.value;
    const selectedDateEntry = (sejour.dates || []).find((entry) => {
      if (typeof entry === "object") return entry.startDate === chosenStartDate;
      return entry === chosenStartDate;
    });
    if (isSessionFull(selectedDateEntry)) return;
    setSelectedStartDate(chosenStartDate);

    if (Array.isArray(sejour.dates)) {
      if (selectedDateEntry && typeof selectedDateEntry === "object") {
        setSelectedEndDate(selectedDateEntry.endDate || "");
      } else {
        setSelectedEndDate("");
      }
    }

    setBasePriceRange(resolveSejourPriceRange(sejour, chosenStartDate));
  };

  const handleAgeGroupChange = (event) => setSelectedAgeGroup(event.target.value);

  const handleRoundTripChange = (checked) => {
    setIsRoundTrip(checked);
    if (!checked) {
      setSelectedReturnCity(selectedDepartureCity);
    }
  };

  const handleDepartureCityChange = (city) => {
    setSelectedDepartureCity(city);
    if (!isRoundTrip) {
      setSelectedReturnCity(city);
    }
  };

  const handleReturnCityChange = (city) => {
    setSelectedReturnCity(city);
  };

  const handleReservation = () => {
    if (!sejour) return;
    const selectedSession = (sejour.dates || []).find((entry) =>
      typeof entry === "object" ? entry.startDate === selectedStartDate : entry === selectedStartDate,
    );
    if (!selectedStartDate || !isPublicBookableSession(sejour.id, selectedSession)) return;

    const queryString =
      `/reserver?sejour=${encodeURIComponent(sejour.id || sejour.name)}` +
      `&startDate=${encodeURIComponent(selectedStartDate)}` +
      `&endDate=${encodeURIComponent(selectedEndDate)}` +
      `&departureCity=${encodeURIComponent(selectedDepartureCity)}` +
      `&returnCity=${encodeURIComponent(selectedReturnCity)}` +
      `&ageGroup=${encodeURIComponent(selectedAgeGroup)}`;

    router.push(queryString);
  };

  const hasData = useMemo(() => Boolean(sejour), [sejour]);

  if (unavailable) return (
    <main className="mx-auto max-w-2xl px-5 py-20 text-center">
      <h1 className="text-3xl font-bold text-[#24173D]">Séjour indisponible</h1>
      <a href="/sejours" className="mt-4 inline-block font-bold text-[#9c2a59] underline">Voir les séjours en ligne</a>
    </main>
  );
  if (!hasData) return <Spinner />;

  return (
    <section className="relative bg-white">
      <GenericSejour sejourData={sejour} reservationPrice={basePriceRange} feedback={feedback} />
      <SejourContent
        sejour={sejour}
        feedback={feedback}
        sections={sejour.sections || []}
        selectedDate={selectedStartDate}
        selectedAgeGroup={selectedAgeGroup}
        handleDateChange={handleDateChange}
        handleAgeGroupChange={handleAgeGroupChange}
        reservationPrice={basePriceRange}
        handleReservation={handleReservation}
        isRoundTrip={isRoundTrip}
        onRoundTripChange={handleRoundTripChange}
        selectedDepartureCity={selectedDepartureCity}
        selectedReturnCity={selectedReturnCity}
        onDepartureCityChange={handleDepartureCityChange}
        onReturnCityChange={handleReturnCityChange}
      />

      <BottomReservationBar
        sejour={sejour}
        selectedDate={selectedStartDate}
        selectedAgeGroup={selectedAgeGroup}
        reservationPrice={basePriceRange}
        transportPrice={transportPrice}
        handleDateChange={handleDateChange}
        handleAgeGroupChange={handleAgeGroupChange}
        handleReservation={handleReservation}
        isRoundTrip={isRoundTrip}
        onRoundTripChange={handleRoundTripChange}
        selectedDepartureCity={selectedDepartureCity}
        selectedReturnCity={selectedReturnCity}
        onDepartureCityChange={handleDepartureCityChange}
        onReturnCityChange={handleReturnCityChange}
      />
    </section>
  );
}
