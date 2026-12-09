import {
    CheckCircle2,
    ClipboardList,
    Loader2,
    SearchCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// Clé de stockage localStorage (conservée pour compatibilité avec anciennes données)
export const STORAGE_KEY = "smart_todo_v1";

export interface StatusDef {
    id: 'todo' | 'doing' | 'review' | 'done';
    label: string;
    Icon: LucideIcon;
    color?: string;
    kanban: boolean; // Visible dans le Kanban (false = seulement dans la vue Terminées)
}

// Statuts des tâches
// `color` alimente le dégradé de la pastille d'icône dans l'en-tête de colonne Kanban
// (bg-gradient-to-br ${status.color}) -- resté vide jusqu'ici, ce qui rendait la pastille
// transparente et l'icône blanche invisible dès que le fond derrière devenait clair (visible
// uniquement par accident en thème sombre, où le fond de page sombre "faisait" le contraste).
// Teintes alignées sur STATUS_COLOR/STATUS_BORDER (timeline.utils.ts) pour rester cohérent
// avec le code couleur déjà utilisé côté Timeline/Gantt.
export const STATUSES: StatusDef[] = [
    { id: "todo",   label: "À faire",   Icon: ClipboardList, kanban: true,  color: "from-blue-500 to-blue-600" },
    { id: "doing",  label: "En cours",  Icon: Loader2,       kanban: true,  color: "from-cyan-500 to-cyan-600" },
    { id: "review", label: "À réviser", Icon: SearchCheck,   kanban: true,  color: "from-amber-500 to-amber-600" },
    { id: "done",   label: "Terminé",   Icon: CheckCircle2,  kanban: false, color: "from-emerald-500 to-emerald-600" },
];

export interface PriorityDef {
    id: 'low' | 'med' | 'high';
    label: string;
}

// Priorités des tâches
export const PRIORITIES: PriorityDef[] = [
    { id: "low", label: "Basse" },
    { id: "med", label: "Moyenne" },
    { id: "high", label: "Haute" },
];

export interface ProjectColor {
    border: string;
    bg: string;
    text: string;
    ring: string;
    glow: string;
}

/** Valeurs hex correspondant exactement à PROJECT_COLORS (même index).
 *  Utilisé partout où des hex sont nécessaires (canvas Timeline, exports, etc.)
 *  pour éviter la duplication et garantir la cohérence avec les badges Kanban. */
export const PROJECT_HEX_COLORS: string[] = [
    '#60a5fa', // [0] blue-400
    '#22d3ee', // [1] cyan-400
    '#34d399', // [2] emerald-400
    '#facc15', // [3] yellow-400
    '#fb923c', // [4] orange-400
    '#fb7185', // [5] rose-400
    '#c084fc', // [6] purple-400
    '#818cf8', // [7] indigo-400
    '#94a3b8', // [8] slate-400
];

// Couleurs de projet pour les badges
export const PROJECT_COLORS: ProjectColor[] = [
    { border: "border-blue-400/40", bg: "bg-blue-400/15", text: "text-blue-200", ring: "ring-blue-400/60", glow: "shadow-blue-500/30" },
    { border: "border-cyan-400/40", bg: "bg-cyan-400/15", text: "text-cyan-200", ring: "ring-cyan-400/60", glow: "shadow-cyan-500/30" },
    { border: "border-emerald-400/40", bg: "bg-emerald-400/15", text: "text-emerald-200", ring: "ring-emerald-400/60", glow: "shadow-emerald-500/30" },
    { border: "border-yellow-400/40", bg: "bg-yellow-400/15", text: "text-yellow-200", ring: "ring-yellow-400/60", glow: "shadow-yellow-500/30" },
    { border: "border-orange-400/40", bg: "bg-orange-400/15", text: "text-orange-200", ring: "ring-orange-400/60", glow: "shadow-orange-500/30" },
    { border: "border-rose-400/40", bg: "bg-rose-400/15", text: "text-rose-200", ring: "ring-rose-400/60", glow: "shadow-rose-500/30" },
    { border: "border-purple-400/40", bg: "bg-purple-400/15", text: "text-purple-200", ring: "ring-purple-400/60", glow: "shadow-purple-500/30" },
    { border: "border-indigo-400/40", bg: "bg-indigo-400/15", text: "text-indigo-200", ring: "ring-indigo-400/60", glow: "shadow-indigo-500/30" },
    { border: "border-slate-400/40", bg: "bg-slate-400/15", text: "text-slate-200", ring: "ring-slate-400/60", glow: "shadow-slate-500/30" },
];

/**
 * Utilisateurs VIP — affichés comme onglets de connexion rapide dans la TitleBar.
 * Modifier cette liste pour choisir qui apparaît dans la barre de titre.
 */
export const VIP_USERS: string[] = [
    "laurent",
    "frederic",
    "jerome",
    "matthieu",
    "william",
    "sakina",
];

// Utilisateurs initiaux pour les installations sans annuaire sauvegardé.
export const FIXED_USERS = [
    { id: "matthieu", name: "Matthieu Maurel", email: "matthieu.maurel@conception-ea.fr" },
    { id: "william", name: "William Cresson", email: "william.cresson@conception-ea.fr" },
    { id: "matteo", name: "Matteo Voltarel", email: "matteo.voltarel@conception-ea.fr" },
    { id: "sandro", name: "Sandro Menardi", email: "sandro.menardi@conception-ea.fr" },
    { id: "jerome", name: "Jerome Voltarel", email: "jerome.voltarel@conception-ea.fr" },
    { id: "laurent", name: "Laurent Marques", email: "laurent.marques@conception-ea.fr" },
    { id: "sakina", name: "Sakina Benhed", email: "contact@conception-ea.fr" },
    { id: "frederic", name: "Fédéric Menardi", email: "frederic.menardi@conception-ea.fr" },
    { id: "dominique", name: "Dominique Bichon", email: "etudes06@conception-ea.fr" },
    { id: "stephane", name: "Stephane Bayle", email: "etudes@conception-ea.fr" },
    { id: "noah", name: "Noah Kacham", email: "noah.kacham@conception-ea.fr" },
    { id: "unassigned", name: "Non assigné", email: "" }, // Gardé pour compatibilité avec anciennes données
];

/** Longueur minimale d'un mot de passe — à garder synchro avec la validation serveur (todox-backend/src/routes/auth.ts). */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * 🔔 Sons de notification disponibles
 */
export interface NotificationSound {
  id: string;
  name: string;
  file: string;
}

export const NOTIFICATION_SOUNDS: NotificationSound[] = [
  { id: "waterdrop", name: "💧 Goutte d'eau", file: "191678__porphyr__waterdrop.wav" },
  { id: "chord", name: "🎵 Accord musical", file: "457518__graham_makes__chord-alert-notification.wav" },
  { id: "popup", name: "✨ Pop-up", file: "512135__beezlefm__pop-up-sound.wav" },
  { id: "notification", name: "🔔 Classique", file: "512136__beezlefm__notification-sound.wav" },
  { id: "gasp", name: "😮 Gasp UI", file: "542035__rob_marion__gasp_ui_notification_4.wav" },
  { id: "message", name: "📱 Message", file: "761464__loudkevin__text-message.mp3" },
];

export const DEFAULT_NOTIFICATION_SOUND = NOTIFICATION_SOUNDS[3].file; // "Classique" par défaut

