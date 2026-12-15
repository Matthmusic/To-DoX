import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { TodoxClient } from '../api.js';
import { ISO_DATE } from '../helpers.js';
import { ok, safe } from './common.js';

// Demandes de congé : mêmes routes (/api/leaves) que l'onglet « Congés » de l'app. Les valideurs
// (Jérôme, Laurent, Frédéric, Sakina) sont désignés par le backend ; seuls eux reçoivent les demandes et
// peuvent les valider ou les refuser. Le PDF est généré par l'app (bouton « PDF » de la demande).

interface Leave {
  id: string;
  userName: string;
  startDate: string;
  startHalf: 'am' | 'pm';
  endDate: string;
  endHalf: 'am' | 'pm';
  kind: string;
  days: number;
  countedSaturdays?: string[];
  status: 'pending' | 'approved' | 'refused';
  decidedByName?: string;
  refusalReason?: string;
  lateNotice: boolean;
}

const HALF = { am: 'matin', pm: 'après-midi' } as const;
const KIND = { recuperation: 'Récupération', conges_payes: 'Congés payés', sans_solde: 'Sans solde' } as const;
const STATUS = { pending: 'en attente', approved: 'validée', refused: 'refusée' } as const;

function describe(l: Leave) {
  return {
    id: l.id,
    qui: l.userName,
    du: `${l.startDate} (${HALF[l.startHalf]})`,
    au: `${l.endDate} (${HALF[l.endHalf]})`,
    nature: KIND[l.kind as keyof typeof KIND] ?? l.kind,
    jours: l.days,
    ...(l.countedSaturdays?.length ? { samediCompte: l.countedSaturdays } : {}),
    statut: STATUS[l.status],
    ...(l.decidedByName ? { decidePar: l.decidedByName } : {}),
    ...(l.refusalReason ? { motifRefus: l.refusalReason } : {}),
    ...(l.status === 'pending' && l.lateNotice ? { alerte: 'Demande à moins d\'un mois du départ' } : {}),
  };
}

export function registerLeaveTools(server: McpServer, client: TodoxClient) {
  server.registerTool(
    'create_leave_request',
    {
      title: 'Demander un congé',
      description:
        'Dépose une demande de congé pour l\'utilisateur connecté. Les valideurs (Jérôme, Laurent, Frédéric, Sakina) sont notifiés. ' +
        'Le nombre de jours est calculé (jours ouvrés, fériés exclus, demi-journées ; chaque samedi de la période compte 1 jour dans la limite de 5 par an) sauf si `days` est fourni. ' +
        'Confirme les dates et la nature avec l\'utilisateur avant de créer.',
      inputSchema: {
        startDate: z.string().regex(ISO_DATE).describe('Premier jour de congé, YYYY-MM-DD'),
        startHalf: z.enum(['am', 'pm']).optional().describe('Début le matin (am, défaut) ou l\'après-midi (pm)'),
        endDate: z.string().regex(ISO_DATE).describe('Dernier jour de congé (inclus), YYYY-MM-DD'),
        endHalf: z.enum(['am', 'pm']).optional().describe('Fin le matin (am) ou l\'après-midi (pm, défaut)'),
        kind: z.enum(['recuperation', 'conges_payes', 'sans_solde']),
        days: z.number().positive().optional().describe('Nombre de jours si différent du calcul automatique (pas de 0,5)'),
      },
    },
    safe(async (a) => ok(describe(await client.post<Leave>('/api/leaves', a))))
  );

  server.registerTool(
    'list_my_leaves',
    { title: 'Mes demandes de congé', description: 'Liste les demandes de congé de l\'utilisateur connecté, avec leur statut.', inputSchema: {} },
    safe(async () => ok((await client.get<Leave[]>('/api/leaves')).map(describe)))
  );

  server.registerTool(
    'list_pending_leaves',
    {
      title: 'Demandes de congé à traiter',
      description: 'Liste les demandes en attente de décision. Réservé aux valideurs (Jérôme, Laurent, Frédéric, Sakina).',
      inputSchema: {},
    },
    safe(async () => ok((await client.get<Leave[]>('/api/leaves/pending')).map(describe)))
  );

  server.registerTool(
    'list_all_leaves',
    {
      title: 'Toutes les demandes de congé',
      description: 'Vue d\'ensemble de toutes les demandes en cours et validées de la société. Réservé aux valideurs (Jérôme, Laurent, Frédéric, Sakina).',
      inputSchema: {
        status: z.enum(['pending', 'approved']).optional().describe('Seulement les demandes en attente (pending) ou validées (approved)'),
        year: z.number().int().optional().describe('Seulement les demandes qui touchent cette année (AAAA)'),
      },
    },
    safe(async ({ status, year }) => {
      const q = new URLSearchParams();
      if (status) q.set('status', status);
      if (year) q.set('year', String(year));
      return ok((await client.get<Leave[]>(`/api/leaves/all${q.size ? `?${q}` : ''}`)).map(describe));
    })
  );

  server.registerTool(
    'team_leaves',
    {
      title: 'Congés de l\'équipe',
      description: 'Calendrier d\'équipe : congés validés ou en attente (champ statut) touchant la période donnée (toute la société si omise).',
      inputSchema: {
        from: z.string().regex(ISO_DATE).optional().describe('Début de période YYYY-MM-DD'),
        to: z.string().regex(ISO_DATE).optional().describe('Fin de période YYYY-MM-DD'),
      },
    },
    safe(async ({ from, to }) => {
      const q = new URLSearchParams();
      if (from) q.set('from', from);
      if (to) q.set('to', to);
      return ok((await client.get<Leave[]>(`/api/leaves/team${q.size ? `?${q}` : ''}`)).map(describe));
    })
  );

  server.registerTool(
    'decide_leave',
    {
      title: 'Valider ou refuser un congé',
      description:
        'Valide ou refuse une demande de congé en attente, au nom de l\'utilisateur connecté (qui doit être un valideur : ' +
        'Jérôme, Laurent, Frédéric ou Sakina). Un seul valideur suffit. Un motif est obligatoire pour un refus. ' +
        'Demande toujours une confirmation explicite à l\'utilisateur avant de décider.',
      inputSchema: {
        leaveId: z.string(),
        decision: z.enum(['approve', 'refuse']),
        reason: z.string().optional().describe('Motif du refus (obligatoire si decision = refuse)'),
      },
    },
    safe(async ({ leaveId, decision, reason }) =>
      ok(describe(await client.post<Leave>(`/api/leaves/${encodeURIComponent(leaveId)}/decision`, { decision, reason })))
    )
  );

  server.registerTool(
    'cancel_leave',
    {
      title: 'Annuler une demande de congé',
      description: 'Annule une demande de l\'utilisateur connecté : en attente, ou validée tant que le congé n\'est pas terminé (les valideurs sont alors prévenus). Pour changer de dates, annuler puis refaire une demande.',
      inputSchema: { leaveId: z.string() },
    },
    safe(async ({ leaveId }) => {
      await client.delete(`/api/leaves/${encodeURIComponent(leaveId)}`);
      return ok('Demande annulée.');
    })
  );
}
