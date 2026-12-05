import { FAMILY_FUNDER, FUNDER_KINDS, funderLabel, readFunders, readReservationQuote } from "./reservationQuote";

export { FAMILY_FUNDER, FUNDER_KINDS, funderLabel, readFunders };

/**
 * Argent d'une inscription, lu de la même façon partout (réservations, finances, séjours, production).
 *
 * Deux questions séparées :
 *   1. Combien coûte l'inscription : prix du séjour (après remise), prix du transport, prix total.
 *   2. Qui le finance : chaque financeur (CAF, structure, autre) et la famille pour le reste,
 *      avec pour chacun ce qui est payé et ce qui reste à payer.
 *
 * Les aides viennent en déduction du total. La famille paie ce que les financeurs ne couvrent pas.
 *
 * Sources, dans l'ordre :
 *   - le devis du dashboard (`payment.quote`, `payment.funders`, `transport.fee`) ;
 *   - le bloc `finance` des dossiers importés en 2026 ;
 *   - sinon l'estimation de la demande (`priced: false`).
 *
 * Plain JavaScript : utilisable côté serveur comme dans le navigateur.
 */

function amount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function withRemaining(funder) {
  return { ...funder, label: funderLabel(funder), remaining: round(Math.max(funder.amount - funder.paid, 0)) };
}

function legacyFinance(raw) {
  const finance = raw?.finance;
  const gross = amount(finance?.grossAmount);
  if (!finance || gross <= 0) return null;
  const transport = amount(finance.transportAmount ?? raw?.transport?.fee);
  const caf = amount(finance.cafAidAmount);
  return {
    stayBeforeDiscount: amount(finance.stayAmount) || round(Math.max(gross - transport, 0)),
    stay: amount(finance.stayAmount) || round(Math.max(gross - transport, 0)),
    discount: null,
    transport,
    total: gross,
    funders: caf > 0 ? [{ id: "caf", kind: "caf", label: "", amount: caf, paid: amount(raw?.payment?.cafPaid) }] : [],
    familyPaid: amount(raw?.payment?.alreadyPaid ?? finance.paidAmount),
  };
}

function estimated(raw) {
  const payment = raw?.payment || raw?.pricing || {};
  const transport = amount(raw?.transport?.fee ?? raw?.transportFee);
  const total = amount(payment.estimatedPriceMax ?? payment.basePriceMax ?? payment.totalPrice ?? payment.basePrice ?? payment.estimatedPriceMin);
  const stay = round(Math.max(total - transport, 0));
  return { stayBeforeDiscount: stay, stay, discount: null, transport, total, funders: [], familyPaid: amount(payment.alreadyPaid) };
}

/**
 * `raw` : données Firestore d'une réservation.
 * Retourne { priced, stay, stayBeforeDiscount, discount, transport, total,
 *            funders: [{ id, kind, label, amount, paid, remaining }] (famille en dernier),
 *            aids, family, paid, remaining }.
 */
export function reservationMoney(raw) {
  const legacy = legacyFinance(raw);
  // Un dossier importé garde son bloc `finance` tant qu'aucun devis n'a été construit dans l'onglet Tarif.
  const builtQuote = Boolean(raw?.payment?.quote || Array.isArray(raw?.payment?.funders));
  const quote = !legacy || builtQuote ? readReservationQuote(raw) : null;
  let source;
  if (quote) {
    source = {
      stayBeforeDiscount: amount(quote.baseStayPrice),
      stay: amount(quote.netStayPrice),
      discount: quote.discount || null,
      transport: amount(quote.transport),
      total: amount(quote.total),
      funders: readFunders(raw?.payment),
      familyPaid: amount(raw?.payment?.alreadyPaid),
    };
  }
  source ||= legacy;
  const priced = Boolean(source);
  source ||= estimated(raw);

  const funders = source.funders.map(withRemaining);
  const aids = round(funders.reduce((sum, funder) => sum + funder.amount, 0));
  const familyAmount = round(Math.max(source.total - aids, 0));
  const family = withRemaining({ id: FAMILY_FUNDER, kind: FAMILY_FUNDER, label: "", amount: familyAmount, paid: source.familyPaid });
  const all = [...funders, family];

  return {
    priced,
    stayBeforeDiscount: source.stayBeforeDiscount,
    stay: source.stay,
    discount: source.discount,
    transport: source.transport,
    total: source.total,
    funders: all,
    aids,
    family,
    paid: round(all.reduce((sum, funder) => sum + funder.paid, 0)),
    remaining: round(all.reduce((sum, funder) => sum + funder.remaining, 0)),
  };
}

/** Totaux d'une liste de réservations : prix, et montants par type de financeur. */
export function sumReservationMoney(rawList) {
  const totals = {
    count: 0, stay: 0, transport: 0, total: 0, aids: 0, paid: 0, remaining: 0,
    byKind: Object.fromEntries([...Object.keys(FUNDER_KINDS), FAMILY_FUNDER].map((kind) => [kind, { amount: 0, paid: 0, remaining: 0 }])),
  };
  (rawList || []).forEach((raw) => {
    const money = reservationMoney(raw);
    totals.count += 1;
    totals.stay += money.stay;
    totals.transport += money.transport;
    totals.total += money.total;
    totals.aids += money.aids;
    totals.paid += money.paid;
    totals.remaining += money.remaining;
    money.funders.forEach((funder) => {
      const entry = totals.byKind[funder.kind];
      entry.amount += funder.amount;
      entry.paid += funder.paid;
      entry.remaining += funder.remaining;
    });
  });
  ["stay", "transport", "total", "aids", "paid", "remaining"].forEach((key) => { totals[key] = round(totals[key]); });
  Object.values(totals.byKind).forEach((entry) => {
    entry.amount = round(entry.amount);
    entry.paid = round(entry.paid);
    entry.remaining = round(entry.remaining);
  });
  return totals;
}
