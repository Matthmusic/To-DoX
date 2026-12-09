import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarOff, Check, ChevronLeft, ChevronRight, FileDown, Send, Trash2, X } from 'lucide-react';
import useStore from '../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import { useTheme } from '../hooks/useTheme';
import { alertModal, confirmModal } from '../utils/confirm';
import { countLeaveDays, isBusinessDay, isLateNotice } from '../utils/leaveDays';
import {
  cancelLeave, createLeave, decideLeave, downloadLeavePdf,
  fetchLeaveConfig, fetchMyLeaves, fetchPendingLeaves, fetchTeamLeaves,
} from '../services/leavesApi';
import type { Leave, LeaveConfig, LeaveHalf, LeaveKind, LeaveStatus } from '../types';

// Onglet « Congés » : demande (formulaire du modèle papier C.E.A), suivi de mes demandes, file de
// validation pour Jérôme / Laurent / Fred, calendrier des congés validés de l'équipe, PDF.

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

const card = 'rounded-2xl border border-[rgba(var(--overlay-rgb),0.1)] bg-[rgba(var(--overlay-rgb),0.04)] p-4';
const field = 'rounded-lg border border-[rgba(var(--overlay-rgb),0.15)] bg-[rgba(var(--overlay-rgb),0.06)] px-3 py-2 text-sm text-theme-primary outline-none focus:border-[rgba(var(--overlay-rgb),0.4)]';
const sel = `${field} pr-8`;
const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

const frDate = (iso: string) => iso.split('-').reverse().join('/');
const frNum = (n: number) => String(n).replace('.', ',');
const todayISO = () => new Date().toISOString().slice(0, 10);
const period = (l: Leave) =>
  l.startDate === l.endDate && l.startHalf === 'am' && l.endHalf === 'pm'
    ? frDate(l.startDate)
    : `${frDate(l.startDate)} (${HALF_LABEL[l.startHalf]}) → ${frDate(l.endDate)} (${HALF_LABEL[l.endHalf]})`;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Erreur inconnue');

function hueOf(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function LeavesView() {
  const { authToken, currentUser } = useStore(useShallow((s) => ({ authToken: s.authToken, currentUser: s.currentUser })));
  const { activeTheme } = useTheme();
  const primary = activeTheme.palette.primary;

  const [config, setConfig] = useState<LeaveConfig | null>(null);
  const [mine, setMine] = useState<Leave[]>([]);
  const [pending, setPending] = useState<Leave[]>([]);
  const [team, setTeam] = useState<Leave[]>([]);
  const [month, setMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });

  const monthRange = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const last = new Date(month.y, month.m + 1, 0).getDate();
    return { from: `${month.y}-${pad(month.m + 1)}-01`, to: `${month.y}-${pad(month.m + 1)}-${pad(last)}` };
  }, [month]);

  const refresh = useCallback(async () => {
    if (!authToken) return;
    try {
      const cfg = await fetchLeaveConfig(authToken);
      setConfig(cfg);
      const [m, t, p] = await Promise.all([
        fetchMyLeaves(authToken),
        fetchTeamLeaves(monthRange.from, monthRange.to, authToken),
        cfg.isValidator ? fetchPendingLeaves(authToken) : Promise.resolve([] as Leave[]),
      ]);
      setMine(m);
      setTeam(t);
      setPending(p);
    } catch {
      /* l'erreur est déjà remontée par le canal partagé de api.ts */
    }
  }, [authToken, monthRange]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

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

  const calc = useMemo(() => {
    if (!startDate || !endDate) return { days: null as number | null, error: '' };
    try { return { days: countLeaveDays(startDate, startHalf, endDate, endHalf), error: '' }; }
    catch (e) { return { days: null, error: errMsg(e) }; }
  }, [startDate, endDate, startHalf, endHalf]);
  const manual = manualDays.trim() ? Number(manualDays.replace(',', '.')) : null;
  const manualValid = manual === null || (manual > 0 && (manual * 2) % 1 === 0);
  const days = manual ?? calc.days;
  const late = !!startDate && isLateNotice(startDate, new Date());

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

  // ── Calendrier d'équipe ──
  const grid = useMemo(() => {
    const first = new Date(month.y, month.m, 1);
    const offset = (first.getDay() + 6) % 7;
    const count = new Date(month.y, month.m + 1, 0).getDate();
    const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
    while (cells.length % 7) cells.push(null);
    return cells;
  }, [month]);
  const iso = (d: number) => `${month.y}-${String(month.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const onLeave = (d: number) => team.filter((l) => l.startDate <= iso(d) && iso(d) <= l.endDate);
  const shiftMonth = (n: number) => setMonth(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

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
                  <li key={l.id} className="rounded-xl border border-[rgba(var(--overlay-rgb),0.08)] p-3">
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
                <span className="text-xs text-theme-secondary">{manual === null ? 'calcul automatique (jours ouvrés)' : 'saisi à la main'}</span>
              </div>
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
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgba(var(--overlay-rgb),0.08)] p-3">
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
                      {l.status === 'pending' && (
                        <button className={`${btn} text-rose-300 hover:bg-rose-500/15`} aria-label="Annuler la demande" onClick={() => run(async () => { if (await confirmModal('Annuler cette demande de congé ?')) await cancelLeave(l.id, authToken!); })}><Trash2 className="h-3.5 w-3.5" />Annuler</button>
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
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-theme-primary">Congés validés de l'équipe</h2>
            <div className="flex items-center gap-2">
              <button className={`${btn} text-theme-secondary hover:text-theme-primary`} onClick={() => shiftMonth(-1)} aria-label="Mois précédent"><ChevronLeft className="h-4 w-4" /></button>
              <span className="w-36 text-center text-sm font-semibold capitalize text-theme-primary">{MONTHS[month.m]} {month.y}</span>
              <button className={`${btn} text-theme-secondary hover:text-theme-primary`} onClick={() => shiftMonth(1)} aria-label="Mois suivant"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wider text-theme-secondary">
            {WEEKDAYS.map((d) => <div key={d}>{d}</div>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {grid.map((d, i) => {
              if (d === null) return <div key={i} />;
              const open = isBusinessDay(iso(d));
              const here = onLeave(d);
              return (
                <div key={i} className={`min-h-[4.5rem] rounded-lg border p-1 ${open ? 'border-[rgba(var(--overlay-rgb),0.08)]' : 'border-transparent bg-[rgba(var(--overlay-rgb),0.03)] opacity-60'} ${iso(d) === todayISO() ? 'ring-1 ring-[rgba(var(--overlay-rgb),0.4)]' : ''}`}>
                  <div className="text-[11px] text-theme-secondary">{d}</div>
                  <div className="flex flex-col gap-0.5">
                    {open && here.map((l) => {
                      const half = iso(d) === l.startDate && l.startHalf === 'pm' ? ' (ap.-midi)' : iso(d) === l.endDate && l.endHalf === 'am' ? ' (matin)' : '';
                      return (
                        <span key={l.id} className="truncate rounded px-1 text-[10.5px] font-medium text-theme-primary" style={{ backgroundColor: `hsl(${hueOf(l.userId)} 55% 40% / 0.45)` }} title={`${l.userName} — ${KIND_LABEL[l.kind]}`}>
                          {l.userName.split(' ')[0]}{half}{l.userId === currentUser ? ' •' : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
