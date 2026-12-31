"use client";

// Page séjour « tout sur une page » : menu collant, sections les unes sous les
// autres (lisibles par Google), photo et texte côte à côte.
// L'ancienne version à onglets reste dans SejourTabs.js (?mise-en-page=onglets).

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { FaChild, FaMapMarkerAlt, FaTrain, FaUsers } from "react-icons/fa";
import ReservationCard from "./ReservationCard";
import ImmersiveGallery from "./ImmersiveGallery";
import SejourRichText from "./SejourRichText";
import SejourTestimonials, { sejourTestimonials } from "./SejourTestimonials";
import { hasSubSectionContent, sectionLabel } from "@/src/lib/sejourRichText";
import { slugify } from "@/src/lib/sejourUrls";
import { ageGroupsLabel } from "@/src/lib/ages";
import { upcomingSessions } from "@/src/lib/availability";

const NAV_OFFSET = 190;

function sejourGalleryImages(sejour, sections, summary) {
  const seen = new Set();
  const collected = [];
  const push = (value) => {
    const src = String(value || "").trim();
    if (!src || (!src.startsWith("/") && !src.startsWith("http")) || seen.has(src)) return;
    seen.add(src);
    collected.push(src);
  };

  if (sejour && Object.prototype.hasOwnProperty.call(sejour, "galleryImages")) {
    (Array.isArray(sejour.galleryImages) ? sejour.galleryImages : []).forEach((entry) => {
      if (typeof entry === "string") push(entry);
      else if (entry && typeof entry === "object") push(entry.src || entry.url || entry.image || entry.photoUrl);
    });
    return collected;
  }

  push(sejour?.heroImage);
  (sejour?.images || []).forEach(push);
  (sejour?.photos || []).forEach(push);
  summary.forEach((sub) => push(sub?.imageSrc));
  sections.forEach((section) => (section?.subSections || []).forEach((sub) => push(sub?.imageSrc)));
  return collected;
}

function buildBlocks(sejour, sections) {
  const used = new Set();
  const uniqueId = (label) => {
    const base = slugify(label) || "section";
    let id = base;
    let n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return id;
  };

  const blocks = [];
  const summary = (sejour?.summarySubsections || []).filter(hasSubSectionContent);
  if (summary.length) blocks.push({ id: uniqueId("en-bref"), label: "En bref", subs: summary, summary: true });

  (sections || []).forEach((section, index) => {
    const subs = (section?.subSections || []).filter(hasSubSectionContent);
    if (!subs.length) return;
    const label = String(section?.title || "").trim() || sectionLabel(subs, `Partie ${index + 1}`);
    blocks.push({ id: uniqueId(label), label, subs });
  });
  return blocks;
}

// Photo + texte, ou suite de textes sans photo regroupés en cartes.
function groupSubs(subs) {
  const groups = [];
  subs.forEach((sub) => {
    if (sub?.imageSrc) {
      groups.push({ type: "feature", sub });
      return;
    }
    const last = groups[groups.length - 1];
    if (last?.type === "text") last.subs.push(sub);
    else groups.push({ type: "text", subs: [sub] });
  });
  return groups;
}

function KeyFacts({ sejour }) {
  const sessions = upcomingSessions(sejour?.dates || []);
  const capacity = Number(sessions.find((session) => Number(session?.capacity) > 0)?.capacity) || 0;
  const ages = ageGroupsLabel(sejour?.ageGroups);
  const departures = (sejour?.stations || [])
    .map((station) => String(station?.name || "").trim())
    .filter((name) => name && !/^sur\s*place$/i.test(name));
  const onSite = (sejour?.stations || []).some((station) => /^sur\s*place$/i.test(String(station?.name || "").trim()));

  const facts = [
    sejour?.location ? { icon: FaMapMarkerAlt, label: "Lieu", value: sejour.location } : null,
    capacity || ages
      ? { icon: capacity ? FaUsers : FaChild, label: "Le groupe", value: [capacity ? `${capacity} jeunes` : "", ages].filter(Boolean).join(" · ") }
      : null,
    departures.length
      ? { icon: FaTrain, label: "Départs", value: `${departures.join(", ")}${onSite ? " ou sur place" : ""}` }
      : null,
  ].filter(Boolean);

  if (!facts.length) return null;
  return (
    <dl className={`mt-8 grid gap-3 ${facts.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
      {facts.map(({ icon: Icon, label, value }) => (
        <div key={label} className="flex gap-3 rounded-2xl border border-[#ecdfe6] bg-white/80 p-4">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#fbe6ef] text-[#C8365A]">
            <Icon aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9c8fa8]">{label}</dt>
            <dd className="mt-0.5 text-[15px] font-semibold leading-snug text-[#24173d]">{value}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

function Feature({ sub, invert, priority }) {
  return (
    <article className="grid items-start gap-6 md:grid-cols-2 md:gap-10">
      <div className={`md:sticky md:top-[200px] ${invert ? "md:order-2" : ""}`}>
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[28px]">
          <Image
            src={sub.imageSrc}
            alt={sub.title || "Photo du séjour"}
            fill
            priority={priority}
            sizes="(min-width: 1024px) 480px, (min-width: 768px) 50vw, 100vw"
            className="object-cover"
          />
        </div>
      </div>
      <div className="min-w-0">
        {sub.title ? (
          <h2 className="font-display text-3xl font-bold leading-tight text-[#24173d] md:text-4xl">{sub.title}</h2>
        ) : null}
        <SejourRichText text={sub.text} className={sub.title ? "mt-5" : ""} />
      </div>
    </article>
  );
}

function TextGroup({ subs }) {
  if (subs.length === 1) {
    const [sub] = subs;
    return (
      <article className="max-w-3xl">
        {sub.title ? (
          <h2 className="font-display text-3xl font-bold leading-tight text-[#24173d] md:text-4xl">{sub.title}</h2>
        ) : null}
        <SejourRichText text={sub.text} className={sub.title ? "mt-5" : ""} />
      </article>
    );
  }

  return (
    <div className="grid gap-5 md:grid-cols-2">
      {subs.map((sub, index) => (
        <article
          key={`${sub.title}-${index}`}
          className={`rounded-[26px] border border-[#ecdfe6] bg-white/85 p-6 shadow-[0_10px_30px_-22px_rgba(36,23,61,0.45)] md:p-7 ${
            subs.length % 2 === 1 && index === subs.length - 1 ? "md:col-span-2" : ""
          }`}
        >
          {sub.title ? (
            <h2 className="font-display text-2xl font-bold leading-tight text-[#24173d] md:text-[28px]">{sub.title}</h2>
          ) : null}
          <SejourRichText text={sub.text} className={sub.title ? "mt-4" : ""} />
        </article>
      ))}
    </div>
  );
}

function SectionNav({ items, activeId }) {
  const listRef = useRef(null);

  useEffect(() => {
    const active = listRef.current?.querySelector(`[data-id="${activeId}"]`);
    const list = listRef.current;
    if (!active || !list) return;
    const left = active.offsetLeft - list.clientWidth / 2 + active.clientWidth / 2;
    list.scrollTo({ left, behavior: "smooth" });
  }, [activeId]);

  const goTo = (event, id) => {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    const top = target.getBoundingClientRect().top + window.scrollY - NAV_OFFSET + 20;
    window.scrollTo({ top, behavior: "smooth" });
    window.history.replaceState(null, "", `#${id}`);
  };

  return (
    <nav
      aria-label="Sommaire du séjour"
      className="sticky top-[100px] z-30 -mx-4 border-b border-black/10 bg-[#fff8ef]/95 px-2 backdrop-blur md:top-[108px] md:-mx-8 md:px-6 lg:top-[114px]"
    >
      <div ref={listRef} className="no-scrollbar flex gap-1 overflow-x-auto">
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <a
              key={item.id}
              data-id={item.id}
              href={`#${item.id}`}
              onClick={(event) => goTo(event, item.id)}
              aria-current={active ? "true" : undefined}
              className={`whitespace-nowrap border-b-[2.5px] px-3 py-3.5 text-[15px] font-medium transition-colors md:px-4 md:text-[16px] ${
                active ? "border-[#C8365A] text-[#C8365A]" : "border-transparent text-[#7c7489] hover:text-[#24173d]"
              }`}
            >
              {item.label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

export default function SejourSections({
  sections,
  sejour,
  feedback,
  selectedDate,
  selectedAgeGroup,
  reservationPrice,
  handleDateChange,
  handleAgeGroupChange,
  handleReservation,
  isRoundTrip,
  onRoundTripChange,
  selectedDepartureCity,
  selectedReturnCity,
  onDepartureCityChange,
  onReturnCityChange,
}) {
  const blocks = useMemo(() => buildBlocks(sejour, sections), [sejour, sections]);
  const testimonials = useMemo(() => sejourTestimonials(sejour, feedback), [sejour, feedback]);
  const galleryImages = useMemo(
    () => sejourGalleryImages(sejour, sections || [], sejour?.summarySubsections || []),
    [sejour, sections],
  );

  const navItems = useMemo(() => {
    const items = blocks.map(({ id, label }) => ({ id, label }));
    if (testimonials.length) items.push({ id: "avis-section", label: "Avis" });
    if (galleryImages.length) items.push({ id: "photos", label: "Photos" });
    return items;
  }, [blocks, testimonials.length, galleryImages.length]);

  const [activeId, setActiveId] = useState(navItems[0]?.id || "");

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = navItems[0]?.id || "";
      for (const item of navItems) {
        const element = document.getElementById(item.id);
        if (element && element.getBoundingClientRect().top <= NAV_OFFSET + 40) current = item.id;
      }
      setActiveId(current);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [navItems]);

  const reservationProps = {
    sejour,
    selectedDate,
    selectedAgeGroup,
    handleDateChange,
    handleAgeGroupChange,
    reservationPrice,
    handleReservation,
    isRoundTrip,
    handleRoundTripChange: onRoundTripChange,
    selectedDepartureCity,
    selectedReturnCity,
    handleDepartureCityChange: onDepartureCityChange,
    handleReturnCityChange: onReturnCityChange,
  };

  let featureCount = 0;

  return (
    <section className="relative overflow-x-clip bg-[#fff8ef] pb-36 md:pb-32 lg:pb-28">
      <div className="pointer-events-none absolute -left-12 top-40 h-56 w-56 rounded-full bg-[#f5d4e4]/55 blur-3xl" />
      <div className="pointer-events-none absolute -right-14 top-[38%] h-64 w-64 rounded-full bg-[#ddd0ff]/50 blur-3xl" />

      <div className="mx-auto w-full max-w-[1480px] px-4 md:px-8">
        {navItems.length > 1 ? <SectionNav items={navItems} activeId={activeId} /> : null}

        <div id="estimation-section" className="relative -top-24" />

        <div className="mt-8 grid gap-10 md:mt-10 lg:grid-cols-[minmax(0,1fr)_360px] xl:gap-14">
          <div className="min-w-0">
            {blocks.length === 0 ? <p className="text-[#3b3058]">Contenu non disponible.</p> : null}

            {blocks.map((block, blockIndex) => (
              <section
                key={block.id}
                id={block.id}
                aria-label={block.label}
                className={`scroll-mt-[190px] space-y-12 md:space-y-16 ${
                  blockIndex > 0 ? "mt-14 border-t border-[#24173d]/10 pt-14 md:mt-20 md:pt-20" : ""
                }`}
              >
                {groupSubs(block.subs).map((group, groupIndex) => {
                  if (group.type === "feature") {
                    const invert = featureCount % 2 === 1;
                    featureCount += 1;
                    return (
                      <Feature
                        key={`${block.id}-${groupIndex}`}
                        sub={group.sub}
                        invert={invert}
                        priority={blockIndex === 0 && groupIndex === 0}
                      />
                    );
                  }
                  return <TextGroup key={`${block.id}-${groupIndex}`} subs={group.subs} />;
                })}
                {block.summary ? <KeyFacts sejour={sejour} /> : null}
              </section>
            ))}

            {testimonials.length ? (
              <div className="mt-14 md:mt-20">
                <SejourTestimonials testimonials={testimonials} feedback={feedback} />
              </div>
            ) : null}
          </div>

          <aside className="hidden lg:block lg:sticky lg:top-[190px] lg:self-start lg:max-h-[calc(100dvh-190px-var(--bottom-bar-height,0px)-5rem)] lg:overflow-y-auto lg:overscroll-contain lg:-mx-4 lg:px-4 lg:pb-4">
            <ReservationCard {...reservationProps} />
          </aside>
        </div>
      </div>

      <div id="reservation-card-mobile" className="mt-14 bg-[#fff8ef] lg:hidden">
        <div className="mx-auto w-full max-w-[1480px] px-4 pb-8 pt-2 md:px-8 md:pb-12">
          <div className="mx-auto max-w-3xl">
            <ReservationCard {...reservationProps} />
          </div>
        </div>
      </div>

      {galleryImages.length ? (
        <div id="photos" className="scroll-mt-[150px]">
          <ImmersiveGallery images={galleryImages} />
        </div>
      ) : null}
    </section>
  );
}
