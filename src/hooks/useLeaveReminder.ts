/**
 * Rappel quotidien des congés à valider (valideurs uniquement) : chaque jour à partir de 10h, une
 * notification Windows tant qu'au moins une demande attend une décision. Un seul rappel par jour ;
 * si To-DoX démarre après 10h, le rappel part au démarrage.
 */
import { useEffect } from 'react';
import useStore from '../store/useStore';
import { fetchLeaveConfig, fetchPendingLeaves } from '../services/leavesApi';
import { playSoundFile } from '../utils/sound';

export const LEAVE_REMINDER_HOUR = 10;
const STORAGE_KEY = 'todox_leave_reminder_last';
const CHECK_EVERY_MS = 60_000;

const localDay = (d: Date) => d.toLocaleDateString('sv-SE'); // AAAA-MM-JJ

/** Le rappel du jour est-il dû ? (après l'heure du rappel, et pas encore envoyé aujourd'hui) */
export function leaveReminderDue(now: Date, lastSentDay: string | null): boolean {
  return now.getHours() >= LEAVE_REMINDER_HOUR && lastSentDay !== localDay(now);
}

export function useLeaveReminder(enabled: boolean) {
  const { authToken, currentUser, notificationSettings } = useStore();

  useEffect(() => {
    if (!enabled || !authToken || !currentUser || !window.electronAPI) return;
    const key = `${STORAGE_KEY}_${currentUser}`;
    let busy = false;
    const check = async () => {
      const now = new Date();
      let last: string | null = null;
      try { last = localStorage.getItem(key); } catch { /* stockage indisponible */ }
      if (busy || !leaveReminderDue(now, last)) return;
      busy = true;
      try {
        const cfg = await fetchLeaveConfig(authToken);
        if (cfg.isValidator) {
          const pending = await fetchPendingLeaves(authToken);
          if (pending.length) {
            const body = pending.length === 1
              ? `Le congé de ${pending[0].userName} attend toujours une validation.`
              : `${pending.length} demandes de congé attendent toujours une validation.`;
            await window.electronAPI!.sendNotification('Congés à valider', body, `leave-reminder-${localDay(now)}`, pending[0].id);
            if (notificationSettings.sound && notificationSettings.soundFile) playSoundFile(notificationSettings.soundFile).catch(() => {});
          }
        }
        // Marqué comme fait même sans demande en attente : on revérifie demain à 10h
        try { localStorage.setItem(key, localDay(now)); } catch { /* stockage indisponible */ }
      } catch {
        /* serveur injoignable : nouvel essai à la prochaine vérification */
      } finally {
        busy = false;
      }
    };
    check();
    const t = setInterval(check, CHECK_EVERY_MS);
    return () => clearInterval(t);
  }, [enabled, authToken, currentUser, notificationSettings.sound, notificationSettings.soundFile]);
}
