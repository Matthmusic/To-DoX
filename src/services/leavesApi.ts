import { apiGet, apiPost, apiDelete, getApiBaseUrl } from './api';
import type { Leave, LeaveConfig, LeaveInput } from '../types';

// Client des demandes de congé (backend : todox-backend/src/routes/leaves.ts).

export const fetchLeaveConfig = (token: string) => apiGet<LeaveConfig>('/api/leaves/config', token);
export const fetchMyLeaves = (token: string) => apiGet<Leave[]>('/api/leaves', token);
export const fetchPendingLeaves = (token: string) => apiGet<Leave[]>('/api/leaves/pending', token);
export const fetchAllLeaves = (token: string) => apiGet<Leave[]>('/api/leaves/all', token);
export const fetchTeamLeaves = (from: string, to: string, token: string) =>
  apiGet<Leave[]>(`/api/leaves/team?from=${from}&to=${to}`, token);
export const createLeave = (input: LeaveInput, token: string) => apiPost<Leave>('/api/leaves', input, token);
export const cancelLeave = (id: string, token: string) => apiDelete(`/api/leaves/${id}`, token);
export const decideLeave = (id: string, decision: 'approve' | 'refuse', reason: string | undefined, token: string) =>
  apiPost<Leave>(`/api/leaves/${id}/decision`, { decision, reason }, token);

/** Télécharge le PDF de la demande (le jeton passe en en-tête, donc pas de simple lien). */
export async function downloadLeavePdf(leave: Leave, token: string): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/api/leaves/${leave.id}/pdf`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Impossible de générer le PDF (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `Demande_conge_${leave.userName.replace(/\s+/g, '_')}_${leave.startDate}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
