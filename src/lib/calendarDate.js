/**
 * Date de calendrier (« 2027-02-13 », jour d'un séjour) en objet Date, à midi heure locale.
 *
 * `new Date("2027-02-13")` vaut minuit en temps universel : affiché aux États-Unis, c'est encore le
 * 12 février au soir. À midi heure locale, le jour reste le même dans tous les fuseaux, pour
 * toLocaleDateString comme pour getDate / getMonth. Une valeur sans jour en tête est lue telle quelle.
 */
export function calendarDate(value) {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  if (!day) return new Date(value);
  return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), 12);
}
