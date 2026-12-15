import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { CalendarOff, Check, ChevronLeft, ChevronRight, FileDown, Send, Trash2, X } from 'lucide-react';
import useStore from '../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import { useTheme } from '../hooks/useTheme';
import { getInitials } from '../utils';
import { alertModal, confirmModal } from '../utils/confirm';
import { countLeave, isBusinessDay, isLateNotice, SATURDAY_LIMIT } from '../utils/leaveDays';
import {
  cancelLeave, createLeave, decideLeave, downloadLeavePdf,
  fetchAllLeaves, fetchLeaveConfig, fetchMyLeaves, fetchPendingLeaves, fetchTeamLeaves,
} from '../services/leavesApi';
import type { Leave, LeaveConfig, LeaveHalf, LeaveKind, LeaveStatus } from '../types';

// Onglet « Congés » : demande (formulaire du modèle papier C.E.A), suivi de mes demandes, file de
// validation et vue d'ensemble pour les valideurs (Jérôme, Laurent, Frédéric, Sakina), calendrier d'équipe, PDF.

const REFRESH_MS = 10_000;
const KIND_LABEL: Record<LeaveKind, string> = { recuperation: 'Récupération', conges_payes: 'Congés payés', sans_solde: 'Sans solde' };
const HALF_LABEL: Record<LeaveHalf, string> = { am: 'matin', pm: 'après-midi' };
const STATUS: Record<LeaveStatus, { label: string; cls: string }> = {
  pending: { label: 'En attente', cls: 'bg-amber-400/15 text-amber-300' },
  approved: { label: 'Validée', cls: 'bg-emerald-400/15 text-emerald-300' },
  refused: { label: 'Refusée', cls: 'bg-rose-400/15 text-rose-300' },
};
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const WEEKDAYS = ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'];

/** Numéro de semaine ISO 8601 (la semaine 1 contient le premier jeudi de l'année). */
function isoWeek(y: number, m: number, d: number): number {
  const t = new Date(Date.UTC(y, m, d));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const jan1 = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - jan1) / 86400000 + 1) / 7);
}

/** Numéro de la semaine de la ligne commençant à l'index `row` d'une grille de mois (cases vides = null). */
function rowWeek(y: number, m: number, cells: (number | null)[], row: number): number {
  const day = cells.slice(row, row + 7).find((c) => c !== null);
  return isoWeek(y, m, day ?? 1);
}


const card = 'rounded-2xl border border-[rgba(var(--overlay-rgb),0.1)] bg-[rgba(var(--overlay-rgb),0.04)] p-4';
const field = 'rounded-lg border border-[rgba(var(--overlay-rgb),0.15)] bg-[rgba(var(--overlay-rgb),0.06)] px-3 py-2 text-sm text-theme-primary outline-none focus:border-[rgba(var(--overlay-rgb),0.4)]';
const sel = `${field} pr-8`;
const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

const frDate = (iso: string) => iso.split('-').reverse().join('/');
const frNum = (n: number) => String(n).replace('.', ',');
const todayISO = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-JJ, date locale
const period = (l: Leave) =>
  l.startDate === l.endDate && l.startHalf === 'am' && l.endHalf === 'pm'
    ? frDate(l.startDate)
    : `${frDate(l.startDate)} (${HALF_LABEL[l.startHalf]}) → ${frDate(l.endDate)} (${HALF_LABEL[l.endHalf]})`;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Erreur inconnue');

// Une teinte bien distincte par personne (attribuée dans l'ordre des identifiants : stable d'un affichage à l'autre)
const HUES = [212, 4, 142, 36, 282, 172, 330, 62, 252, 20, 100, 192];

/** Style d'une pastille de congé : plein si validé, transparent à bordure pointillée si en attente. */
function chipStyle(hue: number, status: LeaveStatus): CSSProperties {
  return status === 'approved'
    ? { backgroundColor: `hsl(${hue} 60% 42%)`, color: '#fff', border: '1px solid transparent' }
    : { backgroundColor: `hsl(${hue} 60% 50% / 0.16)`, border: `1px dashed hsl(${hue} 60% 55%)` };
}

// Mise en évidence d'une demande (lien todox://leave/:id d'un e-mail, ou clic sur une notification).
// nonce change à chaque demande d'ouverture, même pour la même demande.
export type LeaveFocus = { id: string; nonce: number };

export function LeavesView({ focus }: { focus?: LeaveFocus | null } = {}) {
  const { authToken, currentUser, users } = useStore(useShallow((s) => ({ authToken: s.authToken, currentUser: s.currentUser, users: s.users })));
  const { activeTheme } = useTheme();
  const primary = activeTheme.palette.primary;

  const [config, setConfig] = useState<LeaveConfig | null>(null);
  const [mine, setMine] = useState<Leave[]>([]);
  const [pending, setPending] = useState<Leave[]>([]);
  const [all, setAll] = useState<Leave[]>([]);
  const [allFilter, setAllFilter] = useState<'all' | 'pending' | 'approved'>('all');
  const [allQuery, setAllQuery] = useState('');
  const [team, setTeam] = useState<Leave[]>([]);
  const [month, setMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [view, setView] = useState<'month' | 'year'>('month');

  const monthRange = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, '0');
    if (view === 'year') return { from: `${month.y}-01-01`, to: `${month.y}-12-31` };
    const last = new Date(month.y, month.m + 1, 0).getDate();
    return { from: `${month.y}-${pad(month.m + 1)}-01`, to: `${month.y}-${pad(month.m + 1)}-${pad(last)}` };
  }, [month, view]);

  const refresh = useCallback(async () => {
    if (!authToken) return;
    try {
      const cfg = await fetchLeaveConfig(authToken);
      setConfig(cfg);
      const [m, t, p, a] = await Promise.all([
        fetchMyLeaves(authToken),
        fetchTeamLeaves(monthRange.from, monthRange.to, authToken),
        cfg.isValidator ? fetchPendingLeaves(authToken) : Promise.resolve([] as Leave[]),
        cfg.isValidator ? fetchAllLeaves(authToken) : Promise.resolve([] as Leave[]),
      ]);
      setMine(m);
      setTeam(t);
      setPending(p);
      setAll(a);
    } catch {
      /* l'erreur est déjà remontée par le canal partagé de api.ts */
    }
  }, [authToken, monthRange]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  // Défile jusqu'à la demande ciblée dès qu'elle est affichée, puis la surligne quelques secondes
  const [highlight, setHighlight] = useState<string | null>(null);
  const [focusDone, setFocusDone] = useState<number | null>(null);
  useEffect(() => {
    if (!focus || focusDone === focus.nonce) return;
    const el = document.querySelector<HTMLElement>(`[data-leave-id="${CSS.escape(focus.id)}"]`);
    if (!el) {
      // Demande introuvable une fois les listes chargées : déjà traitée ou annulée
      if (config && focusDone !== focus.nonce) {
        setFocusDone(focus.nonce);
        if (![...mine, ...pending, ...all].some((l) => l.id === focus.id)) alertModal('Cette demande de congé n\'existe plus (annulée entre-temps).');
      }
      return;
    }
    setFocusDone(focus.nonce);
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlight(focus.id);
    const t = setTimeout(() => setHighlight(null), 4000);
    return () => clearTimeout(t);
  }, [focus, focusDone, config, mine, pending, all]);
  const hl = (id: string): CSSProperties | undefined => (highlight === id ? { boxShadow: `0 0 0 2px ${primary}` } : undefined);

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); await refresh(); } catch (e) { await alertModal(errMsg(e)); }
  };

  // ── Formulaire ──
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startHalf, setStartHalf] = useState<LeaveHalf>('am');
  const [endHalf, setEndHalf] = useState<LeaveHalf>('pm');
  const [kind, setKind] = useState<LeaveKind>('conges_payes');
  const [manualDays, setManualDays] = useState('');
  const [sending, setSending] = useState(false);

  // Samedis déjà décomptés dans mes demandes en cours ou validées (quota de 5 par an)
  const usedSaturdays = useMemo(() => mine.filter((l) => l.status !== 'refused').flatMap((l) => l.countedSaturdays ?? []), [mine]);
  const calc = useMemo(() => {
    if (!startDate || !endDate) return { days: null as number | null, saturdays: [] as string[], error: '' };
    try { const r = countLeave(startDate, startHalf, endDate, endHalf, usedSaturdays); return { days: r.days, saturdays: r.saturdays, error: '' }; }
    catch (e) { return { days: null, saturdays: [] as string[], error: errMsg(e) }; }
  }, [startDate, endDate, startHalf, endHalf, usedSaturdays]);
  const satYear = startDate.slice(0, 4);
  const satUsed = usedSaturdays.filter((d) => d.startsWith(satYear)).length + calc.saturdays.filter((d) => d.startsWith(satYear)).length;
  const manual = manualDays.trim() ? Number(manualDays.replace(',', '.')) : null;
  const manualValid = manual === null || (manual > 0 && (manual * 2) % 1 === 0);
  const days = manual ?? calc.days;
  // Une saisie clavier passe par des années transitoires (0002, 0202…) que isLateNotice refuse : ne jamais planter le rendu
  const late = useMemo(() => {
    if (!startDate) return false;
    try { return isLateNotice(startDate, new Date()); } catch { return false; }
  }, [startDate]);

  const submit = async () => {
    if (!authToken || days === null || !manualValid) return;
    setSending(true);
    try {
      await createLeave({ startDate, startHalf, endDate, endHalf, kind, ...(manual !== null ? { days: manual } : {}) }, authToken);
      setStartDate(''); setEndDate(''); setStartHalf('am'); setEndHalf('pm'); setManualDays('');
      await refresh();
    } catch (e) {
      await alertModal(errMsg(e));
    } finally {
      setSending(false);
    }
  };

  // ── File de validation ──
  const [refusing, setRefusing] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const approve = (l: Leave) => run(async () => {
    if (await confirmModal(`Valider le congé de ${l.userName} (${period(l)}, ${frNum(l.days)} j) ?`)) await decideLeave(l.id, 'approve', undefined, authToken!);
  });
  const refuse = (l: Leave) => run(async () => {
    await decideLeave(l.id, 'refuse', reason.trim(), authToken!);
    setRefusing(null);
    setReason('');
  });
  const pdf = (l: Leave) => run(() => downloadLeavePdf(l, authToken!));
  // Un congé validé peut être annulé tant qu'il n'est pas terminé ; pour changer de dates, on refait une demande.
  const cancel = (l: Leave) => run(async () => {
    const msg = l.status === 'approved'
      ? `Annuler ce congé validé (${period(l)}) ? Les valideurs seront prévenus. Pour changer les dates, faites ensuite une nouvelle demande.`
      : 'Annuler cette demande de congé ?';
    if (await confirmModal(msg)) await cancelLeave(l.id, authToken!);
  });
  const shownAll = useMemo(() => {
    const q = allQuery.trim().toLowerCase();
    return all.filter((l) => (allFilter === 'all' || l.status === allFilter) && (!q || l.userName.toLowerCase().includes(q)));
  }, [all, allFilter, allQuery]);

  // ── Calendrier d'équipe ──
  const hueFor = useMemo(() => {
    const ids = [...new Set([...users.map((u) => u.id), ...team.map((l) => l.userId)])].sort();
    const index = new Map(ids.map((id, k) => [id, k]));
    return (id: string) => HUES[(index.get(id) ?? 0) % HUES.length];
  }, [users, team]);
  const grid = useMemo(() => {
    const first = new Date(month.y, month.m, 1);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(month.y, month.m + 1, 0).getDate();
    const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
    while (cells.length % 7) cells.push(null);
    return cells;
  }, [month]);
  const iso = (d: number) => `${month.y}-${String(month.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  // Un congé s'affiche les jours ouvrés, et les samedis que le décompte a retenus
  const onLeave = (d: number) => team.filter((l) => l.startDate <= iso(d) && iso(d) <= l.endDate && (isBusinessDay(iso(d)) || (l.countedSaturdays ?? []).includes(iso(d))));
  const shiftMonth = (n: number) => setMonth(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const shiftPeriod = (n: number) => (view === 'year' ? setMonth(({ y, m }) => ({ y: y + n, m })) : shiftMonth(n));

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-[80%] max-w-[1400px] flex-col gap-4 px-2 py-4 max-[1200px]:w-full max-[1200px]:px-4">
        <div className="flex items-center gap-3">
          <CalendarOff className="h-5 w-5 shrink-0" style={{ color: primary }} />
          <h1 className="text-lg font-bold text-theme-primary">Congés</h1>
          {config?.isValidator && pending.length > 0 && (
            <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">{pending.length} à traiter</span>
          )}
        </div>

        {/* À traiter (valideurs) */}
        {config?.isValidator && (
          <section className={card} aria-label="Demandes à traiter">
            <h2 className="mb-3 text-sm font-bold text-theme-primary">Demandes à traiter</h2>
            {pending.length === 0 ? (
              <p className="text-sm text-theme-secondary">Aucune demande en attente.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {pending.map((l) => (
                  <li key={l.id} data-leave-id={l.id} className={`rounded-xl border border-[rgba(var(--overlay-rgb),0.08)] p-3 transition-shadow`} style={hl(l.id)}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-theme-primary">{l.userName} · {KIND_LABEL[l.kind]} · {frNum(l.days)} j</div>
                        <div className="text-xs text-theme-secondary">{period(l)}</div>
                        {l.lateNotice && <div className="mt-0.5 text-xs text-amber-300">Demandé à moins d'un mois du départ</div>}
                      </div>
                      <div className="flex items-center gap-2">
                        <button className={`${btn} bg-[rgba(var(--overlay-rgb),0.08)] text-theme-primary hover:bg-[rgba(var(--overlay-rgb),0.14)]`} onClick={() => pdf(l)} title="Aperçu PDF"><FileDown className="h-3.5 w-3.5" />PDF</button>
                        <button className={`${btn} bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30`} onClick={() => approve(l)}><Check className="h-3.5 w-3.5" />Valider</button>
                        <button className={`${btn} bg-rose-500/15 text-rose-300 hover:bg-rose-500/25`} onClick={() => { setRefusing(refusing === l.id ? null : l.id); setReason(''); }}><X className="h-3.5 w-3.5" />Refuser</button>
                      </div>
                    </div>
                    {refusing === l.id && (
                      <div className="mt-3 flex flex-col gap-2">
                        <textarea className={`${field} w-full`} rows={2} placeholder="Motif du refus (obligatoire)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
                        <div className="flex justify-end gap-2">
                          <button className={`${btn} text-theme-secondary hover:text-theme-primary`} onClick={() => setRefusing(null)}>Annuler</button>
                          <button className={`${btn} bg-rose-500/25 text-rose-200 hover:bg-rose-500/35`} disabled={!reason.trim()} onClick={() => refuse(l)}>Confirmer le refus</button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Vue d'ensemble (valideurs) : toutes les demandes en cours et validées, avec les PDF */}
        {config?.isValidator && (
          <section className={card} aria-label="Toutes les demandes">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-theme-primary">Toutes les demandes <span className="font-normal text-theme-secondary">({shownAll.length})</span></h2>
              <div className="flex flex-wrap items-center gap-2">
                <input className={`${field} w-56`} placeholder="Rechercher une personne" aria-label="Rechercher une personne" value={allQuery} onChange={(e) => setAllQuery(e.target.value)} />
                <div className="flex overflow-hidden rounded-lg border border-[rgba(var(--overlay-rgb),0.15)]" role="group" aria-label="Filtrer par statut">
                  {([['all', 'Toutes'], ['pending', 'En cours'], ['approved', 'Validées']] as const).map(([v, label]) => (
                    <button key={v} className={`px-3 py-1.5 text-xs font-semibold transition-colors ${allFilter === v ? 'bg-[rgba(var(--overlay-rgb),0.14)] text-theme-primary' : 'text-theme-secondary hover:text-theme-primary'}`} aria-pressed={allFilter === v} onClick={() => setAllFilter(v)}>{label}</button>
                  ))}
                </div>
              </div>
            </div>
            {shownAll.length === 0 ? (
              <p className="text-sm text-theme-secondary">Aucune demande.</p>
            ) : (
              <ul className="flex max-h-[28rem] flex-col gap-2 overflow-y-auto pr-1">
                {shownAll.map((l) => (
                  <li key={l.id} data-leave-id={l.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgba(var(--overlay-rgb),0.08)] p-3 transition-shadow`} style={hl(l.id)}>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-theme-primary">{l.userName} · {KIND_LABEL[l.kind]} · {frNum(l.days)} j</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[l.status].cls}`}>{STATUS[l.status].label}</span>
                      </div>
                      <div className="text-xs text-theme-secondary">{period(l)}</div>
                      {l.status === 'approved' && l.decidedByName && <div className="text-xs text-theme-secondary">Validée par {l.decidedByName}</div>}
                    </div>
                    <button className={`${btn} bg-[rgba(var(--overlay-rgb),0.08)] text-theme-primary hover:bg-[rgba(var(--overlay-rgb),0.14)]`} onClick={() => pdf(l)} title="Télécharger le PDF"><FileDown className="h-3.5 w-3.5" />PDF</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          {/* Nouvelle demande */}
          <section className={card} aria-label="Nouvelle demande">
            <h2 className="mb-3 text-sm font-bold text-theme-primary">Nouvelle demande</h2>
            <div className="flex flex-col gap-3">
              {([['Du (début de congé)', startDate, setStartDate, startHalf, setStartHalf], ['Au (inclus)', endDate, setEndDate, endHalf, setEndHalf]] as const).map(([label, date, setDate, half, setHalf]) => (
                <div key={label} className="flex flex-wrap items-center gap-2">
                  <span className="w-full text-xs font-semibold text-theme-secondary">{label}</span>
                  <input type="date" className={field} value={date} min={todayISO()} onChange={(e) => { setDate(e.target.value); if (label.startsWith('Du') && !endDate) setEndDate(e.target.value); }} />
                  <select className={sel} value={half} onChange={(e) => setHalf(e.target.value as LeaveHalf)} aria-label={`${label} : matin ou après-midi`}>
                    <option value="am">Matin</option>
                    <option value="pm">Après-midi</option>
                  </select>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-full text-xs font-semibold text-theme-secondary">Nature du congé</span>
                <select className={sel} value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)}>
                  {(Object.keys(KIND_LABEL) as LeaveKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-full text-xs font-semibold text-theme-secondary">Nombre de jours</span>
                <input className={`${field} w-24`} inputMode="decimal" placeholder={calc.days !== null ? frNum(calc.days) : '—'} value={manualDays} onChange={(e) => setManualDays(e.target.value)} aria-label="Nombre de jours (laisser vide pour le calcul automatique)" />
                <span className="text-xs text-theme-secondary">{manual === null ? 'calcul automatique (jours ouvrés + samedis)' : 'saisi à la main'}</span>
              </div>
              {calc.saturdays.length > 0 && (
                <p className="text-xs text-theme-secondary">dont {calc.saturdays.length} samedi{calc.saturdays.length > 1 ? 's' : ''} compté{calc.saturdays.length > 1 ? 's' : ''} ({satUsed}/{SATURDAY_LIMIT} samedis utilisés en {satYear})</p>
              )}
              {calc.error && <p className="text-xs text-rose-300">{calc.error}</p>}
              {!manualValid && <p className="text-xs text-rose-300">Le nombre de jours doit être positif, par pas de 0,5.</p>}
              {late && <p className="text-xs text-amber-300">La demande de congé est à déposer 1 mois avant la date de départ. Vous pouvez l'envoyer quand même.</p>}
              <div className="flex justify-end">
                <button className={`${btn} text-white`} style={{ backgroundColor: primary }} disabled={sending || days === null || !manualValid} onClick={submit}>
                  <Send className="h-3.5 w-3.5" />Envoyer{days !== null ? ` (${frNum(days)} j)` : ''}
                </button>
              </div>
            </div>
          </section>

          {/* Mes demandes */}
          <section className={card} aria-label="Mes demandes">
            <h2 className="mb-3 text-sm font-bold text-theme-primary">Mes demandes</h2>
            {mine.length === 0 ? (
              <p className="text-sm text-theme-secondary">Aucune demande pour le moment.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {mine.map((l) => (
                  <li key={l.id} data-leave-id={l.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgba(var(--overlay-rgb),0.08)] p-3 transition-shadow`} style={hl(l.id)}>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-theme-primary">{KIND_LABEL[l.kind]} · {frNum(l.days)} j</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[l.status].cls}`}>{STATUS[l.status].label}</span>
                      </div>
                      <div className="text-xs text-theme-secondary">{period(l)}</div>
                      {l.status !== 'pending' && l.decidedByName && (
                        <div className="text-xs text-theme-secondary">{l.status === 'approved' ? 'Validée' : 'Refusée'} par {l.decidedByName}{l.refusalReason ? ` : ${l.refusalReason}` : ''}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button className={`${btn} bg-[rgba(var(--overlay-rgb),0.08)] text-theme-primary hover:bg-[rgba(var(--overlay-rgb),0.14)]`} onClick={() => pdf(l)}><FileDown className="h-3.5 w-3.5" />PDF</button>
                      {(l.status === 'pending' || (l.status === 'approved' && l.endDate >= todayISO())) && (
                        <button className={`${btn} text-rose-300 hover:bg-rose-500/15`} aria-label="Annuler la demande" onClick={() => cancel(l)}><Trash2 className="h-3.5 w-3.5" />Annuler</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Calendrier d'équipe */}
        <section className={card} aria-label="Calendrier de l'équipe">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-theme-primary">Congés de l'équipe</h2>
            <div className="flex items-center gap-3">
              <div className="flex overflow-hidden rounded-lg border border-[rgba(var(--overlay-rgb),0.15)]" role="group" aria-label="Affichage du calendrier">
                {(['month', 'year'] as const).map((v) => (
                  <button key={v} className={`px-3 py-1.5 text-xs font-semibold transition-colors ${view === v ? 'bg-[rgba(var(--overlay-rgb),0.14)] text-theme-primary' : 'text-theme-secondary hover:text-theme-primary'}`} aria-pressed={view === v} onClick={() => setView(v)}>{v === 'month' ? 'Mois' : 'Année'}</button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button className={`${btn} text-theme-secondary hover:text-theme-primary`} onClick={() => shiftPeriod(-1)} aria-label={view === 'year' ? 'Année précédente' : 'Mois précédent'}><ChevronLeft className="h-4 w-4" /></button>
                <span className="w-36 text-center text-sm font-semibold capitalize text-theme-primary">{view === 'year' ? month.y : `${MONTHS[month.m]} ${month.y}`}</span>
                <button className={`${btn} text-theme-secondary hover:text-theme-primary`} onClick={() => shiftPeriod(1)} aria-label={view === 'year' ? 'Année suivante' : 'Mois suivant'}><ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
          </div>
          {view === 'year' ? (
            <YearGrid year={month.y} team={team} hueFor={hueFor} onPickMonth={(m) => { setMonth({ y: month.y, m }); setView('month'); }} />
          ) : (
            <>
              <div className="grid grid-cols-[1.75rem_repeat(7,minmax(0,1fr))] gap-1 text-center text-[11px] font-semibold uppercase tracking-wider text-theme-secondary">
                <div title="Numéro de semaine">Sem</div>
                {WEEKDAYS.map((d) => <div key={d}>{d}</div>)}
              </div>
              <div className="mt-1 grid grid-cols-[1.75rem_repeat(7,minmax(0,1fr))] gap-1">
                {grid.map((d, i) => {
                  const wk = i % 7 === 0
                    ? <div className="flex items-start justify-center pt-1 text-[11px] font-semibold text-theme-secondary opacity-70" title={`Semaine ${rowWeek(month.y, month.m, grid, i)}`}>{rowWeek(month.y, month.m, grid, i)}</div>
                    : null;
                  if (d === null) return <Fragment key={i}>{wk}<div /></Fragment>;
                  const here = onLeave(d);
                  const open = isBusinessDay(iso(d)) || here.length > 0;
                  return (
                    <Fragment key={i}>{wk}
                    <div className={`min-h-[4.5rem] rounded-lg border p-1 ${open ? 'border-[rgba(var(--overlay-rgb),0.08)]' : 'border-transparent bg-[rgba(var(--overlay-rgb),0.03)] opacity-60'} ${iso(d) === todayISO() ? 'ring-1 ring-[rgba(var(--overlay-rgb),0.4)]' : ''}`}>
                      <div className="text-[11px] text-theme-secondary">{d}</div>
                      <div className="flex flex-col gap-0.5">
                        {here.map((l) => {
                          const half = iso(d) === l.startDate && l.startHalf === 'pm' ? ' ½pm' : iso(d) === l.endDate && l.endHalf === 'am' ? ' ½am' : '';
                          return (
                            <span key={l.id} className="truncate rounded px-1 text-[10.5px] font-semibold text-theme-primary" style={chipStyle(hueFor(l.userId), l.status)} title={`${l.userName} — ${KIND_LABEL[l.kind]} (${STATUS[l.status].label.toLowerCase()})`}>
                              {getInitials(l.userName)}{half}{l.userId === currentUser ? ' •' : ''}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    </Fragment>
                  );
                })}
              </div>
            </>
          )}
          <Legend team={team} hueFor={hueFor} />
        </section>
      </div>
    </div>
  );
}

/** Légende : une couleur par personne (initiales), plein = validé, transparent = en attente. */
function Legend({ team, hueFor }: { team: Leave[]; hueFor: (id: string) => number }) {
  const people = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of team) if (!seen.has(l.userId)) seen.set(l.userId, l.userName);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  }, [team]);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-theme-secondary" aria-label="Légende">
      {people.map(([id, name]) => (
        <span key={id} className="flex items-center gap-1.5">
          <span className="inline-flex h-5 min-w-[1.6rem] items-center justify-center rounded px-1 text-[10px] font-bold" style={chipStyle(hueFor(id), 'approved')}>{getInitials(name)}</span>{name}
        </span>
      ))}
      <span className="flex items-center gap-1.5"><span className="inline-block h-4 w-6 rounded" style={chipStyle(212, 'pending')} />en attente de validation</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-4 w-6 rounded" style={chipStyle(212, 'approved')} />validé</span>
    </div>
  );
}

/** Vue à l'année : douze mini-calendriers ; couleur et initiales par personne, transparent = en attente. */
function YearGrid({ year, team, hueFor, onPickMonth }: { year: number; team: Leave[]; hueFor: (id: string) => number; onPickMonth: (month: number) => void }) {
  const today = todayISO();
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {MONTHS.map((name, m) => {
        const offset = (new Date(year, m, 1).getDay() + 6) % 7;
        const count = new Date(year, m + 1, 0).getDate();
        const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
        return (
          <div key={name}>
            <button className="mb-1 text-xs font-bold capitalize text-theme-primary hover:underline" onClick={() => onPickMonth(m)} aria-label={`Voir ${name} ${year}`}>{name}</button>
            <div className="grid grid-cols-[1rem_repeat(7,minmax(0,1fr))] gap-0.5 text-center text-[9px] font-semibold uppercase text-theme-secondary">
              <div title="Numéro de semaine">S</div>
              {WEEKDAYS.map((d) => <div key={d}>{d[0]}</div>)}
            </div>
            <div className="mt-0.5 grid grid-cols-[1rem_repeat(7,minmax(0,1fr))] gap-0.5">
              {cells.map((d, i) => {
                const wk = i % 7 === 0
                  ? <div className="flex h-8 items-center justify-center text-[9px] font-semibold text-theme-secondary opacity-70" title={`Semaine ${rowWeek(year, m, cells, i)}`}>{rowWeek(year, m, cells, i)}</div>
                  : null;
                if (d === null) return <Fragment key={i}>{wk}<div /></Fragment>;
                const date = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                const here = team.filter((l) => l.startDate <= date && date <= l.endDate && (isBusinessDay(date) || (l.countedSaturdays ?? []).includes(date)));
                const tip = here.map((l) => `${l.userName} — ${KIND_LABEL[l.kind]} (${STATUS[l.status].label.toLowerCase()})`).join('\n') || undefined;
                const ring = date === today ? 'ring-1 ring-[rgba(var(--overlay-rgb),0.6)]' : '';
                if (here.length === 0) {
                  return (
                    <Fragment key={i}>{wk}<div title={tip} className={`flex h-8 items-center justify-center rounded text-[10px] ${isBusinessDay(date) ? 'text-theme-secondary' : 'bg-[rgba(var(--overlay-rgb),0.04)] text-theme-secondary opacity-50'} ${ring}`}>{d}</div></Fragment>
                  );
                }
                const first = here[0];
                const multi = here.length > 1;
                // plusieurs personnes le même jour : bandes de couleur ; une seule : pastille à ses initiales
                const style: CSSProperties = multi
                  ? { background: `linear-gradient(${here.map((l, k) => `hsl(${hueFor(l.userId)} 60% ${l.status === 'approved' ? 42 : 50}% / ${l.status === 'approved' ? 1 : 0.4}) ${(k * 100) / here.length}% ${((k + 1) * 100) / here.length}%`).join(', ')})` }
                  : chipStyle(hueFor(first.userId), first.status);
                return (
                  <Fragment key={i}>{wk}<div title={tip} className={`relative flex h-8 items-end justify-center rounded pb-0.5 text-[10px] font-bold leading-none ${first.status === 'approved' || multi ? 'text-white' : 'text-theme-primary'} ${ring}`} style={style}>
                    <span className="absolute left-0.5 top-0.5 text-[8px] font-medium opacity-80">{d}</span>
                    {multi ? `${here.length}×` : getInitials(first.userName)}
                  </div></Fragment>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
