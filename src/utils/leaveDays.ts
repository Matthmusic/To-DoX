// Calcul du nombre de jours d'une demande de congé : jours ouvrés (lundi-vendredi) hors jours
// fériés français, plus les samedis (jusqu'à 5 par an), avec demi-journées. Le même calcul existe côté interface (src/utils/leaveDays.ts).

export type Half = 'am' | 'pm';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function parse(iso: string): Date {
  const m = ISO.exec(iso);
  if (!m) throw new Error(`Date invalide : ${iso}`);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    throw new Error(`Date invalide : ${iso}`);
  }
  return d;
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86400000);
}

/** Dimanche de Pâques (algorithme grégorien anonyme). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const holidayCache = new Map<number, Set<string>>();

export function frenchHolidays(year: number): Set<string> {
  let set = holidayCache.get(year);
  if (set) return set;
  const p = (m: number, d: number) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const easter = easterSunday(year);
  set = new Set([
    p(1, 1), p(5, 1), p(5, 8), p(7, 14), p(8, 15), p(11, 1), p(11, 11), p(12, 25),
    fmt(addDays(easter, 1)),  // lundi de Pâques
    fmt(addDays(easter, 39)), // Ascension
    fmt(addDays(easter, 50)), // lundi de Pentecôte
  ]);
  holidayCache.set(year, set);
  return set;
}

export function isBusinessDay(iso: string): boolean {
  const d = parse(iso);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !frenchHolidays(d.getUTCFullYear()).has(iso);
}

/** Nombre maximal de samedis décomptés par personne et par année civile. */
export const SATURDAY_LIMIT = 5;

export interface LeaveCount {
  days: number;
  /** Samedis décomptés dans cette demande (dates AAAA-MM-JJ) : consomment le quota annuel. */
  saturdays: string[];
}

/**
 * Décompte d'une demande : jours ouvrés (lundi-vendredi, hors jours fériés) + samedis, chaque samedi
 * de la période comptant pour un jour dans la limite de SATURDAY_LIMIT par année civile. `usedSaturdays`
 * liste les samedis déjà décomptés dans les autres demandes en cours ou validées de la personne.
 * Une demi-journée de début « après-midi » ou de fin « matin » compte pour 0,5. Lève une erreur si la
 * période est incohérente ou sans aucun jour décompté.
 */
export function countLeave(
  startDate: string,
  startHalf: Half,
  endDate: string,
  endHalf: Half,
  usedSaturdays: readonly string[] = [],
): LeaveCount {
  const start = parse(startDate);
  const end = parse(endDate);
  if (end < start) throw new Error('La date de fin précède la date de début');
  // Garde-fou : une saisie clavier passe par des années transitoires (0002, 0020, 0202…) qui feraient
  // parcourir des siècles jour par jour.
  if ((end.getTime() - start.getTime()) / 86400000 > 366) throw new Error('Période trop longue (366 jours au maximum)');
  if (startDate === endDate && startHalf === 'pm' && endHalf === 'am') {
    throw new Error('La fin précède le début (après-midi → matin le même jour)');
  }
  const usedByYear = new Map<string, number>();
  for (const s of usedSaturdays) usedByYear.set(s.slice(0, 4), (usedByYear.get(s.slice(0, 4)) ?? 0) + 1);

  const saturdays: string[] = [];
  let total = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const key = fmt(d);
    let counts = isBusinessDay(key);
    if (!counts && d.getUTCDay() === 6 && !frenchHolidays(d.getUTCFullYear()).has(key)) {
      const year = key.slice(0, 4);
      if ((usedByYear.get(year) ?? 0) < SATURDAY_LIMIT) {
        counts = true;
        usedByYear.set(year, (usedByYear.get(year) ?? 0) + 1);
        saturdays.push(key);
      }
    }
    if (!counts) continue;
    let v = 1;
    if (key === startDate && startHalf === 'pm') v -= 0.5;
    if (key === endDate && endHalf === 'am') v -= 0.5;
    total += v;
  }
  if (total <= 0) throw new Error('Aucun jour décompté dans la période demandée (week-ends et jours fériés exclus)');
  return { days: total, saturdays };
}

export function countLeaveDays(
  startDate: string,
  startHalf: Half,
  endDate: string,
  endHalf: Half,
  usedSaturdays: readonly string[] = [],
): number {
  return countLeave(startDate, startHalf, endDate, endHalf, usedSaturdays).days;
}

/** Demi-journée numérotée depuis l'époque : sert à détecter les chevauchements. */
export function slotIndex(iso: string, half: Half): number {
  return Math.floor(parse(iso).getTime() / 86400000) * 2 + (half === 'pm' ? 1 : 0);
}

/** Vrai si le début du congé est à moins d'un mois de la date de la demande. */
export function isLateNotice(startDate: string, requestedAt: Date): boolean {
  const limit = new Date(Date.UTC(requestedAt.getUTCFullYear(), requestedAt.getUTCMonth() + 1, requestedAt.getUTCDate()));
  return parse(startDate) < limit;
}
