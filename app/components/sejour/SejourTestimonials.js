import { FaQuoteLeft, FaStar } from "react-icons/fa";

export function sejourTestimonials(sejour, feedback) {
  const fromFeedback = Array.isArray(feedback?.testimonials) ? feedback.testimonials : [];
  if (fromFeedback.length) return fromFeedback.map((item) => ({ quote: item.quote, author: item.author }));
  const local = Array.isArray(sejour?.testimonials) ? sejour.testimonials : [];
  return local.map((item) => ({ quote: item?.quote, author: item?.author })).filter((item) => item.quote);
}

export default function SejourTestimonials({ testimonials, feedback, id = "avis-section" }) {
  if (!testimonials?.length) return null;
  const topCategories = Array.isArray(feedback?.topCategories) ? feedback.topCategories : [];
  const reviewsCount = Number(feedback?.reviewsCount) || 0;
  const average = Number(feedback?.avgGlobal);
  const [first, ...others] = testimonials;

  return (
    <section id={id} className="relative scroll-mt-[180px] overflow-hidden rounded-[30px] bg-[#1d1238] px-5 py-7 text-white md:px-8 md:py-10">
      <div className="pointer-events-none absolute -left-12 top-12 h-44 w-44 rounded-full bg-[#B8336A]/35 blur-3xl" />
      <div className="pointer-events-none absolute -right-16 bottom-8 h-52 w-52 rounded-full bg-[#7f5cff]/30 blur-3xl" />

      <div className="relative grid gap-8 md:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-5">
          {first?.quote ? (
            <blockquote className="rounded-3xl border border-white/20 bg-white/10 p-5 backdrop-blur-sm md:p-6">
              <FaQuoteLeft className="text-[#ffd7e8]" />
              <p className="mt-3 text-xl font-semibold leading-relaxed text-white md:text-3xl">{first.quote}</p>
              <cite className="mt-3 block text-sm font-bold uppercase tracking-[0.08em] not-italic text-[#ffd7e8]">{first.author}</cite>
            </blockquote>
          ) : null}

          <div className="grid gap-3 md:grid-cols-2">
            {others.slice(0, 4).map((item, index) => (
              <blockquote key={index} className="rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm">
                <p className="text-sm font-semibold leading-relaxed text-white/95">{item.quote}</p>
                {item.author ? (
                  <cite className="mt-2 block text-xs font-bold uppercase tracking-[0.08em] not-italic text-[#ffd7e8]">{item.author}</cite>
                ) : null}
              </blockquote>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-white/20 bg-white/10 p-5 backdrop-blur-sm">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#ffd7e8]">Avis & retours</p>
            <div className="mt-3 flex items-end gap-3">
              <p className="text-5xl font-black leading-none">{Number.isNaN(average) ? "--" : average.toFixed(2)}</p>
              <div className="pb-1">
                <div className="flex gap-1 text-[#ffd7e8]">
                  {[...Array(5)].map((_, index) => <FaStar key={index} />)}
                </div>
                <p className="mt-1 text-xs font-semibold text-white/85">{reviewsCount} avis vérifiés</p>
              </div>
            </div>
          </div>

          {topCategories.length > 0 ? (
            <div className="space-y-2 rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm">
              {topCategories.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-white/90">{item.label}</span>
                  <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-[#ffd7e8]">{item.average}/10</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
