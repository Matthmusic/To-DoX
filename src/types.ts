// Types pour les tâches To-DoX

/**
 * Mode de thème de l'application
 */
export type ThemeMode = 'light' | 'dark' | 'auto';

/**
 * Palette de couleurs pour un thème
 */
export interface ThemePalette {
  // Couleurs principales
  primary: string;      // Couleur d'accent principale (ex: cyan)
  secondary: string;    // Couleur d'accent secondaire (ex: purple)

  // Backgrounds
  bgPrimary: string;    // Fond principal de l'app
  bgSecondary: string;  // Fond des cartes/panels
  bgTertiary: string;   // Fond des inputs/selects

  // Texte
  textPrimary: string;  // Texte principal
  textSecondary: string; // Texte secondaire
  textMuted: string;    // Texte désactivé

  // Bordures
  borderPrimary: string; // Bordures principales
  borderAccent: string;  // Bordures accentuées

  // Gradients (pour les backgrounds)
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
}

/**
 * Définition complète d'un thème
 */
export interface Theme {
  id: string;           // Identifiant unique (ex: "cyberpunk", "ocean")
  name: string;         // Nom affiché (ex: "Cyberpunk Dark")
  mode: 'light' | 'dark'; // Mode du thème (pas auto, c'est pour les thèmes prédéfinis)
  palette: ThemePalette;
  custom: boolean;      // true si c'est un thème personnalisé par l'utilisateur
}

/**
 * Configuration du système de thèmes (persistée)
 */
export interface ThemeSettings {
  mode: ThemeMode;           // Mode actuel (light/dark/auto)
  activeThemeId: string;     // ID du thème actif (ex: "cyberpunk")
  customThemes: Theme[];     // Thèmes personnalisés créés par l'utilisateur
  customAccentColor?: string; // Couleur d'accent custom (hex) - override si définie
}

/**
 * Interface pour l'API Electron exposée via preload
 */
export interface StoredData {
  tasks?: Task[];
  directories?: Directories;
  projectHistory?: string[];
  projectColors?: Record<string, number>;
  users?: User[];
  usersUpdatedAt?: number;
  notificationSettings?: NotificationSettings;
  themeSettings?: ThemeSettings;
  comments?: Record<string, Comment[]>;
  templates?: TaskTemplate[];
  savedReports?: SavedReport[];
  appNotifications?: AppNotification[];
  timeEntries?: TimeEntry[];
  outlookConfig?: OutlookConfig;
  outlookConfigs?: Record<string, OutlookConfig>;
}

/**
 * Configuration de l'intégration Outlook / ICS
 */
export interface OutlookConfig {
  enabled: boolean;
  icsUrl: string;           // URL publiée par Outlook (lecture)
  exportEnabled: boolean;   // Générer todox-tasks.ics (écriture)
  lastSync: number | null;
}

/**
 * Événement Outlook importé depuis un flux ICS
 */
export interface OutlookEvent {
  uid: string;
  title: string;
  start: string;       // YYYY-MM-DD
  end: string;         // YYYY-MM-DD (exclusif, comme DTEND en ICS)
  allDay: boolean;
  startTime?: string;  // "HH:mm" pour les réunions timed (non all-day)
  endTime?: string;    // "HH:mm" pour les réunions timed (non all-day)
  location?: string;
}

/**
 * Saisie d'heures sur un projet pour un jour donné (feuille de pointage)
 */
export interface TimeEntry {
  id: string;
  project: string;    // Nom du projet (UPPERCASE)
  date: string;       // ISO YYYY-MM-DD
  hours: number;      // Heures pointées (décimal, ex: 1.5 = 1h30)
  userId: string;     // Identifiant de l'utilisateur
  note?: string;      // Commentaire optionnel
  createdAt: number;  // Timestamp de création
  updatedAt: number;  // Timestamp de dernière modif
}

export interface ElectronAPI {
  isElectron: boolean;
  // Stockage sécurisé du token JWT (auth backend)
  authSaveToken: (userId: string, token: string) => Promise<{ success: boolean; encrypted: boolean }>;
  authGetToken: (userId: string) => Promise<string | null>;
  authClearToken: (userId: string) => Promise<{ success: boolean }>;
  openFolder: (path: string) => Promise<void>;
  getPathForFile: (file: File) => string;
  openExternalUrl: (url: string) => Promise<void>;
  printHtml: (html: string) => Promise<void>;
  checkForUpdates: () => Promise<UpdateInfo>;
  downloadUpdate: () => Promise<boolean>;
  installUpdate: () => void;
  getAppVersion: () => Promise<string>;
  getSoundUrl: (soundFile: string) => Promise<{ success: boolean; url?: string; error?: string }>;
  onUpdateAvailable: (callback: (info: UpdateInfo) => void) => void;
  onUpdateNotAvailable: (callback: () => void) => void;
  onDownloadProgress: (callback: (progress: DownloadProgress) => void) => void;
  onUpdateDownloaded: (callback: (info: UpdateInfo) => void) => void;
  onUpdateError: (callback: (error: { message: string }) => void) => void;
  windowMinimize: () => Promise<void>;
  windowMaximize: () => Promise<boolean>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  selectProjectFolder: () => Promise<{ success: boolean; path?: string; canceled?: boolean; name?: string }>;
  sendNotification: (title: string, body: string, tag?: string, leaveId?: string) => Promise<void>;
  requestNotificationPermission: () => Promise<boolean>;
  // Vidéo « Nouveautés » après une mise à jour
  whatsNewCheck?: () => Promise<{ version: string; show: boolean }>;
  whatsNewMarkSeen?: () => Promise<void>;
  // Clic sur une notification Windows de congé
  onOpenLeave?: (callback: (leaveId: string) => void) => () => void;
  logError: (errorLog: ErrorLog) => Promise<{ success: boolean; logPath?: string; error?: string }>;
  setNativeTheme: (source: 'light' | 'dark' | 'system') => Promise<boolean>;
  getSystemTheme: () => Promise<'light' | 'dark'>;
  onSystemThemeChanged: (callback: (data: { shouldUseDarkColors: boolean }) => void) => void;
  // Cast — Google Home / Chromecast
  castDiscover: () => Promise<{ success: boolean; devices: CastDevice[]; error?: string }>;
  castLaunch: (host: string, port: number, appId?: string) => Promise<{ success: boolean; url?: string; warning?: string; error?: string }>;
  castGetReceiverUrl: () => Promise<{ success: boolean; receiverUrl?: string; error?: string }>;
  getLoginItem: () => Promise<{ openAtLogin: boolean }>;
  setLoginItem: (openAtLogin: boolean) => Promise<boolean>;
  // Outlook / ICS
  outlook: {
    fetchUrl: (url: string) => Promise<{ success: boolean; data?: string; error?: string }>;
    writeIcs: (filePath: string, content: string) => Promise<{ success: boolean; error?: string }>;
    getIcsPath: (storagePath: string) => Promise<{ success: boolean; path?: string; error?: string }>;
    startHttpServer: (icsPath: string) => Promise<{ success: boolean; url?: string; port?: number; error?: string }>;
    stopHttpServer: () => Promise<{ success: boolean }>;
    getServerUrl: () => Promise<{ success: boolean; url?: string; port?: number }>;
    saveDroppedMail: (storagePath: string, fileName: string, bytes: Uint8Array) => Promise<{ success: boolean; path?: string; error?: string }>;
  };
  // Intégration Claude Desktop (optionnel : absent des anciennes versions du preload)
  claude?: {
    status: () => Promise<ClaudeIntegrationStatus>;
    install: (session: ClaudeSession | null) => Promise<{ success: boolean; files?: string[]; changed?: boolean; error?: string }>;
    uninstall: () => Promise<{ success: boolean; error?: string }>;
    syncSession: (session: ClaudeSession | null) => Promise<{ success: boolean; written?: boolean; error?: string }>;
  };
}

/** Session partagée avec le serveur MCP To-DoX (intégration Claude Desktop) */
export interface ClaudeSession {
  apiUrl: string;
  token: string;
  userId: string | null;
}

export interface ClaudeIntegrationStatus {
  supported: boolean;
  enabled: boolean;         // intégration activée dans To-DoX
  claudeDetected: boolean;  // dossier de config de Claude Desktop trouvé
  configured: boolean;      // entrée « todox » présente dans la config de Claude
  bundleFound: boolean;     // serveur MCP embarqué présent
  sessionPresent: boolean;  // session partagée écrite
}

export interface CastDevice {
  name: string;
  host: string;
  port: number;
  model: string;
}

export interface ErrorLog {
  message: string;
  stack: string;
  componentStack: string;
  timestamp: string;
  boundary: string;
}

export interface UpdateInfo {
  version: string;
  releaseNotes?: string;
}

export interface DownloadProgress {
  percent: number;
  transferred: number;
  total: number;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

/**
 * Sous-tâche d'une tâche
 */
export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  createdAt: number;
  completedAt: number | null;
  completedBy: string | null;
  assignedTo?: string[];      // IDs des utilisateurs affectés (multi)
  startDate?: string | null;  // YYYY-MM-DD — début pour la timeline
  endDate?: string | null;    // YYYY-MM-DD — fin pour la timeline
}

/**
 * Jour de travail planifié pour la vue Gantt
 */
export interface GanttDay {
  date: string;       // ISO YYYY-MM-DD
  userIds?: string[]; // Utilisateurs assignés pour ce jour (multi-affectation)
}

export type RecurrenceType = 'daily' | 'weekly' | 'monthly';

export interface Recurrence {
  type: RecurrenceType;
  endsAt?: number; // timestamp optionnel de fin de récurrence
}

/**
 * Template de sous-tâches réutilisable
 */
export interface TaskTemplate {
  id: string;
  name: string;
  subtaskTitles: string[];
}

/**
 * Rapport sauvegardé (CR)
 */
export interface SavedReport {
  id: string;
  generatedAt: number;
  generatedBy: string;
  periodType: 'weekly_current' | 'weekly_previous' | 'weekly_both' | 'monthly_current' | 'monthly_previous';
  periodLabel: string;
  taskCount: number;
  reportText: string;
}

/**
 * Type de notification in-app
 */
export type AppNotifType =
  | 'review_requested'   // Assigné comme réviseur
  | 'review_validated'   // Tâche validée
  | 'review_rejected'    // Corrections demandées
  | 'review_stale'       // En révision depuis trop longtemps
  | 'comment_mention'    // @mention dans un commentaire
  | 'comment_added'     // Nouveau commentaire sur une tâche où on est impliqué
  | 'leave_requested'   // Demande de congé à valider (valideurs uniquement)
  | 'leave_approved'    // Congé validé
  | 'leave_refused'     // Congé refusé
  | 'leave_cancelled';  // Congé validé annulé par le demandeur (valideurs)

/**
 * Notification in-app (workflow de révision)
 */
export interface AppNotification {
  id: string;
  type: AppNotifType;
  taskId?: string;       // absent pour les notifications de congé
  leaveRequestId?: string; // présent pour les notifications de congé
  taskTitle: string;
  fromUserId: string;
  toUserId: string;
  message: string;
  createdAt: number;
  readAt?: number;
  deletedBy?: string[];  // IDs des utilisateurs ayant supprimé cette notification pour eux
}

/**
 * Structure d'une tâche
 */
export interface Task {
  id: string;
  title: string;
  project: string;
  due: string | null;
  priority: 'low' | 'med' | 'high';
  status: 'todo' | 'doing' | 'review' | 'done';
  createdBy: string;
  assignedTo: string[];
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  notes: string;
  archived: boolean;
  archivedAt: number | null;
  subtasks: Subtask[];
  favorite: boolean;
  deletedAt: number | null;
  ganttDays?: GanttDay[];
  order?: number;               // Ordre manuel dans la colonne
  recurrence?: Recurrence;      // Récurrence automatique
  // ── Workflow de révision ─────────────────────────────────────
  reviewers?: string[];         // IDs des réviseurs désignés
  reviewValidatedBy?: string;   // ID de celui qui a validé
  reviewValidatedAt?: number;   // Timestamp de validation
  reviewRejectedBy?: string;    // ID de celui qui a demandé des corrections
  reviewRejectedAt?: number;    // Timestamp du rejet
  rejectionComment?: string;    // Commentaire obligatoire au rejet
  movedToReviewBy?: string;     // ID de celui qui a soumis la tâche en révision
  movedToReviewAt?: number;     // Timestamp du passage en révision
  convertedFromSubtask?: { parentTaskId: string; parentTaskTitle: string };
  // string|undefined : jamais encore synchronisé/pas de parent. null : explicitement
  // détaché côté serveur (seule valeur transmissible en JSON pour "vider" ce champ via
  // PUT /api/tasks/:id — voir todox-backend/src/routes/tasks.ts, `parentTaskId` y est
  // stocké/renvoyé en `string | null`, jamais normalisé en undefined comme les champs
  // de revue ci-dessus).
  parentTaskId?: string | null;     // ID de la tâche parente (hiérarchie de tâches)
}

/**
 * Données pour créer une nouvelle tâche
 */
export interface TaskData {
  title: string;
  project?: string;
  due?: string;
  priority?: 'low' | 'med' | 'high';
  status?: 'todo' | 'doing' | 'review' | 'done';
  createdBy?: string; // ID de l'utilisateur créateur
  assignedTo?: string[]; // IDs des utilisateurs affectés (affectation multiple)
  notes?: string;
  folderPath?: string;
  convertedFromSubtask?: { parentTaskId: string; parentTaskTitle: string };
}

/**
 * Utilisateur de l'application
 */
export interface User {
  id: string;
  name: string;
  email: string;
  role?: 'admin' | 'member'; // absent pour les users pas encore migrés vers le backend
}

/**
 * Statistiques d'un projet
 */
export interface ProjectStats {
  project: string;
  total: number;
  done: number;
  pct: number;
  completedAt: number | null;
}

/**
 * Projet archivé
 */
export interface ArchivedProject {
  project: string;
  total: number;
  done: number;
  pct: number;
  archivedAt: number | null;
}

/**
 * Progression des sous-tâches
 */
export interface SubtaskProgress {
  completed: number;
  total: number;
  percentage: number;
}

/**
 * Mapping projet -> chemin de dossier
 */
export type Directories = Record<string, string>;

/**
 * Commentaire sur une tâche
 */
export interface Comment {
  id: string;
  taskId: string;
  userId: string;
  text: string;
  createdAt: number;
  deletedAt: number | null; // Soft-delete pour sync multi-user
}

/**
 * Configuration des notifications desktop
 */
export interface NotificationSettings {
  enabled: boolean; // Activer/désactiver les notifications
  deadlineNotifications: boolean; // Notifier échéances dans 24h
  staleTaskNotifications: boolean; // Notifier tâches "à relancer" (>3j en doing)
  checkInterval: number; // Intervalle de vérification en minutes (défaut: 30)
  quietHoursEnabled: boolean; // Mode "Ne pas déranger"
  quietHoursStart: string; // Heure de début (format "HH:MM")
  quietHoursEnd: string; // Heure de fin (format "HH:MM")
  sound: boolean; // Son sur les notifications
  soundFile: string; // Fichier audio à jouer (nom du fichier dans src/sounds)
  ganttNotifications?: boolean; // Notifier les journées Gantt planifiées pour aujourd'hui
}

/**
 * Messagerie instantanée (backend : /api/chat)
 */
export interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  text: string;              // vide si le message a été supprimé
  taskId: string | null;     // tâche liée (cliquable)
  createdAt: number;
  deletedAt: number | null;
}

export interface ChatConversation {
  id: string;
  type: 'direct' | 'project';
  project: string | null;       // salon de projet
  participantIds: string[];     // conversation directe : les deux membres
  lastMessageAt: number;
  lastReadAt: number | null;
  unreadCount: number;
  lastMessage: ChatMessage | null;
}

/**
 * Journal d'activité (backend : /api/activity)
 */
export type ActivityType =
  | 'task_created' | 'task_deleted' | 'task_restored' | 'task_archived' | 'task_unarchived'
  | 'status_changed' | 'title_changed' | 'project_changed' | 'due_changed' | 'priority_changed'
  | 'assignees_changed' | 'reviewers_added' | 'review_validated' | 'review_rejected'
  | 'subtask_added' | 'subtask_checked' | 'subtask_unchecked' | 'subtask_renamed' | 'subtask_deleted'
  | 'comment_added';

export interface ActivityLog {
  id: string;
  userId: string;          // auteur de la modification
  taskId: string;
  taskTitle: string;       // titre au moment de l'action
  project: string;         // projet au moment de l'action
  type: ActivityType;
  details: Record<string, unknown>;
  createdAt: number;
}

// ── Demandes de congé ──────────────────────────────────────────────────────────

export type LeaveKind = 'recuperation' | 'conges_payes' | 'sans_solde';
export type LeaveHalf = 'am' | 'pm';
export type LeaveStatus = 'pending' | 'approved' | 'refused';

export interface Leave {
  id: string;
  userId: string;
  userName: string;
  startDate: string; // AAAA-MM-JJ
  startHalf: LeaveHalf;
  endDate: string;
  endHalf: LeaveHalf;
  kind: LeaveKind;
  days: number;
  countedSaturdays: string[]; // samedis décomptés (AAAA-MM-JJ), 5 par an au maximum
  status: LeaveStatus;
  requestedAt: number;
  decidedById?: string;
  decidedByName?: string;
  decidedAt?: number;
  refusalReason?: string;
  lateNotice: boolean; // demande déposée à moins d'un mois du départ
}

export interface LeaveInput {
  startDate: string;
  startHalf: LeaveHalf;
  endDate: string;
  endHalf: LeaveHalf;
  kind: LeaveKind;
  days?: number;
}

export interface LeaveConfig {
  validatorIds: string[];
  isValidator: boolean;
}
