import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { todayISO, devError } from "./utils";
import { migrateTask } from "./utils/taskMigration";

// Store and Types
import useStore from "./store/useStore";
import { useShallow } from 'zustand/react/shallow';
import type { StoredData, Task } from "./types";

type StoredDataRaw = Omit<StoredData, 'tasks'> & { tasks?: unknown[] };

// Composants toujours nécessaires au premier rendu (vue Kanban + ses panneaux de base) --
// restent en import statique.
import {
    TaskEditPanel,
    TaskCard,
    ConfirmModalHost,
    KanbanHeaderPremium,
    KanbanBoard,
} from "./components";
import { alertModal } from "./utils/confirm";
import { playSoundFile } from "./utils/sound";

// Vues alternatives et panneaux modaux : ouverts occasionnellement, jamais tous en même
// temps -- chargés à la demande (React.lazy) plutôt que dans le bundle initial. Le module
// exporte le composant en export nommé (convention du projet), d'où le .then() qui
// l'adapte en export par défaut attendu par lazy(), sans toucher aux fichiers sources.
// Cf. /impeccable audit : bundle principal signalé à 1.28 Mo par Vite avant ce découpage.
const TimelineView = lazy(() => import("./components/TimelineView").then(m => ({ default: m.TimelineView })));
const DashboardView = lazy(() => import("./components/DashboardView").then(m => ({ default: m.DashboardView })));
const TermineesView = lazy(() => import("./components/TermineesView").then(m => ({ default: m.TermineesView })));
const TimesheetView = lazy(() => import("./components/TimesheetView").then(m => ({ default: m.TimesheetView })));
const LeavesView = lazy(() => import("./components/LeavesView").then(m => ({ default: m.LeavesView })));
type LeaveFocus = import("./components/LeavesView").LeaveFocus;
const WeeklyReportModal = lazy(() => import("./components/WeeklyReportModal").then(m => ({ default: m.WeeklyReportModal })));
const ArchivePanel = lazy(() => import("./components/archive/ProjectArchivePanel").then(m => ({ default: m.ProjectArchivePanel })));
const TaskArchivePanel = lazy(() => import("./components/archive/TaskArchivePanel").then(m => ({ default: m.TaskArchivePanel })));
const ProjectDirs = lazy(() => import("./components/settings/ProjectDirs").then(m => ({ default: m.ProjectDirs })));
const ProjectsListPanel = lazy(() => import("./components/settings/ProjectsListPanel").then(m => ({ default: m.ProjectsListPanel })));
const AdminProjectsPanel = lazy(() => import("./components/settings/AdminProjectsPanel").then(m => ({ default: m.AdminProjectsPanel })));
const UsersPanel = lazy(() => import("./components/settings/UsersPanel").then(m => ({ default: m.UsersPanel })));
const AccountPanel = lazy(() => import("./components/settings/AccountPanel").then(m => ({ default: m.AccountPanel })));
const ShortcutsHelpPanel = lazy(() => import("./components/ShortcutsHelpPanel").then(m => ({ default: m.ShortcutsHelpPanel })));
const NotificationsPanel = lazy(() => import("./components/settings/NotificationsPanel").then(m => ({ default: m.NotificationsPanel })));
const ThemePanel = lazy(() => import("./components/settings/ThemePanel").then(m => ({ default: m.ThemePanel })));
const TemplatesPanel = lazy(() => import("./components/settings/TemplatesPanel").then(m => ({ default: m.TemplatesPanel })));
const OutlookPanel = lazy(() => import("./components/settings/OutlookPanel").then(m => ({ default: m.OutlookPanel })));
const ClaudePanel = lazy(() => import("./components/settings/ClaudePanel").then(m => ({ default: m.ClaudePanel })));

// Clé dupliquée depuis ClaudePanel (CLAUDE_ONBOARDING_KEY) : l'importer directement
// ferait entrer ClaudePanel dans le bundle principal et annulerait le lazy() ci-dessus.
const CLAUDE_ONBOARDING_KEY = 'todox_claude_onboarding_seen';
function shouldShowClaudeOnboarding(): boolean {
    if (!window.electronAPI?.claude) return false;
    try { return !localStorage.getItem(CLAUDE_ONBOARDING_KEY); } catch { return false; }
}

// Hooks personnalisés
import { useFilters } from "./hooks/useFilters";
import { useDragAndDrop } from "./hooks/useDragAndDrop";
import { useDefaultShortcuts } from "./hooks/useKeyboardShortcuts";
import { useNotifications } from "./hooks/useNotifications";
import { useLeaveReminder } from "./hooks/useLeaveReminder";
import { WhatsNewModal } from "./components/WhatsNewModal";
import { latestWhatsNew, whatsNewFor, type WhatsNewEntry } from "./whatsNew";

// Contexts
import { ShortcutsProvider, type ShortcutsContextValue } from "./contexts/ShortcutsContext";

// Hook Outlook
import { useOutlookSync } from "./hooks/useOutlookSync";

// Error Boundary
import { ErrorBoundary } from "./components/ErrorBoundary";
import { RightSidebar } from "./components/RightSidebar";

interface ContextMenuData {
    x: number | null;
    y: number | null;
    task: Task;
}

interface ReviewerPickerDialogProps {
    taskId: string;
    onConfirm: (reviewerIds: string[]) => void;
    onDismiss: () => void;
}

function ReviewerPickerDialog({ taskId, onConfirm, onDismiss }: ReviewerPickerDialogProps) {
    const { tasks, users, currentUser } = useStore(useShallow((s) => ({ tasks: s.tasks, users: s.users, currentUser: s.currentUser })));
    const task = tasks.find(t => t.id === taskId);
    const [selected, setSelected] = useState<string[]>(task?.reviewers || []);
    const sortedUsers = [...users].sort((a, b) => {
        if (a.id === currentUser) return -1;
        if (b.id === currentUser) return 1;
        return 0;
    });

    if (!task) return null;

    return (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="w-80 rounded-2xl border border-violet-400/30 bg-theme-secondary p-5 shadow-2xl">
                <h3 className="mb-1 text-sm font-bold text-theme-primary">Désigner un réviseur</h3>
                <p className="mb-4 text-xs text-slate-400 leading-relaxed">
                    La tâche <span className="text-violet-300 font-semibold">"{task.title}"</span> est en révision.
                    Choisissez un ou plusieurs réviseurs.
                </p>
                <div className="space-y-1 max-h-48 overflow-y-auto mb-4">
                    {sortedUsers.map(user => (
                        <label key={user.id} className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-[rgba(var(--overlay-rgb),0.05)] cursor-pointer transition">
                            <input
                                type="checkbox"
                                checked={selected.includes(user.id)}
                                onChange={(e) => setSelected(e.target.checked
                                    ? [...selected, user.id]
                                    : selected.filter(id => id !== user.id)
                                )}
                                className="h-4 w-4 rounded accent-violet-400"
                            />
                            <span className="text-sm text-slate-100">{user.name}</span>
                        </label>
                    ))}
                </div>
                <div className="flex gap-2">
                    <button
                        onClick={() => onConfirm(selected)}
                        disabled={selected.length === 0}
                        className="flex-1 rounded-xl bg-violet-500/80 px-3 py-2 text-sm font-semibold text-theme-primary transition hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        Confirmer
                    </button>
                    <button
                        onClick={onDismiss}
                        className="rounded-xl border border-[rgba(var(--overlay-rgb),0.1)] bg-[rgba(var(--overlay-rgb),0.05)] px-3 py-2 text-sm text-slate-400 transition hover:bg-[rgba(var(--overlay-rgb),0.1)]"
                    >
                        Plus tard
                    </button>
                </div>
            </div>
        </div>
    );
}

/**
 * To Do X — Application Kanban minimaliste et intelligente
 * Composant principal orchestrant l'interface et la logique métier
 */
export default function ToDoX() {
    // Note: useApiSync est maintenant appelé dans App.tsx pour éviter le problème de chicken-and-egg

    const { tasks, directories, projectHistory, users, collapsedProjects, archiveProject, renameProject, currentUser, viewAsUser, appNotifications, notificationSettings, setReviewers, pendingReviewDialogTaskId, setPendingReviewDialogTaskId, setHighlightedTaskId } = useStore(useShallow((s) => ({ tasks: s.tasks, directories: s.directories, projectHistory: s.projectHistory, users: s.users, collapsedProjects: s.collapsedProjects, archiveProject: s.archiveProject, renameProject: s.renameProject, currentUser: s.currentUser, viewAsUser: s.viewAsUser, appNotifications: s.appNotifications, notificationSettings: s.notificationSettings, setReviewers: s.setReviewers, pendingReviewDialogTaskId: s.pendingReviewDialogTaskId, setPendingReviewDialogTaskId: s.setPendingReviewDialogTaskId, setHighlightedTaskId: s.setHighlightedTaskId })));

    const mentionCount = currentUser
        ? appNotifications.filter(n => !n.readAt && !n.deletedBy?.includes(currentUser) && n.toUserId === currentUser && n.type === 'comment_mention').length
        : 0;

    const {
        filterProject,
        setFilterProject,
        filterSearch,
        setFilterSearch,
        grouped,
        filteredTasks,
        filterUser,
    } = useFilters(tasks, viewAsUser ?? currentUser);

    // Mode consultation : on visualise un autre utilisateur → pas de modification possible
    const isReadOnly = !!viewAsUser && viewAsUser !== currentUser;

    const {
        handleDragStart,
        handleDragStartProject,
        handleDrop,
        handleDragOverTask,
        handleDropOnTask,
        handleDragLeaveTask,
        dropIndicator,
        nestTarget,
    } = useDragAndDrop();

    // UI State Management
    const [showDirPanel, setShowDirPanel] = useState(false);
    const [showArchivePanel, setShowArchivePanel] = useState(false);
    const [showTaskArchivePanel, setShowTaskArchivePanel] = useState(false);
    const [showUsersPanel, setShowUsersPanel] = useState(false);
    const [showAccountPanel, setShowAccountPanel] = useState(false);
    const [showWeeklyReportPanel, setShowWeeklyReportPanel] = useState(false);
    const [showProjectsListPanel, setShowProjectsListPanel] = useState(false);
    const [showAdminProjectsPanel, setShowAdminProjectsPanel] = useState(false);
    const [showHelpPanel, setShowHelpPanel] = useState(false);
    // Vidéo « Nouveautés » : au premier lancement après une mise à jour (une fois par version)
    const [whatsNew, setWhatsNew] = useState<WhatsNewEntry | null>(null);
    useEffect(() => {
        const api = window.electronAPI;
        api?.whatsNewCheck?.().then(({ version, show }) => {
            if (!show) return;
            const entry = whatsNewFor(version);
            // Notée comme vue seulement quand on la ferme (Passer / Fermer) : si la fenêtre n'a pas
            // été vue, elle revient au prochain démarrage. Sans vidéo pour cette version : tout de suite.
            if (entry) setWhatsNew(entry);
            else api.whatsNewMarkSeen?.().catch(() => {});
        }).catch(() => {});
    }, []);
    const closeWhatsNew = useCallback(() => {
        setWhatsNew(null);
        window.electronAPI?.whatsNewMarkSeen?.().catch(() => {});
    }, []);
    const [showSearch, setShowSearch] = useState(false);
    const [showNotificationsPanel, setShowNotificationsPanel] = useState(false);
    const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() =>
        localStorage.getItem('todox_notif_enabled') !== 'false'
    );
    const [showThemesPanel, setShowThemesPanel] = useState(false);
    const [showTemplatesPanel, setShowTemplatesPanel] = useState(false);
    const [showOutlookPanel, setShowOutlookPanel] = useState(false);
    // Assistant « Utiliser To-DoX avec Claude » : ouvert automatiquement au premier démarrage
    const [showClaudePanel, setShowClaudePanel] = useState<boolean>(shouldShowClaudeOnboarding);
    const [contextMenu, setContextMenu] = useState<ContextMenuData | null>(null);
    const [centeredTask, setCenteredTask] = useState<Task | null>(null);
    const [activeView, setActiveView] = useState<'kanban' | 'timeline' | 'dashboard' | 'terminées' | 'pointage' | 'conges'>('kanban');
    const importFileRef = useRef<HTMLInputElement>(null);
    const searchInputRef = useRef<{ focus: () => void }>(null);
    const quickAddRef = useRef<{ focus: () => void; prefillProject: (project: string) => void }>(null);
    const [quickAddTrigger, setQuickAddTrigger] = useState(0);
    const [quickAddWithProject, setQuickAddWithProject] = useState<{ count: number; project: string } | null>(null);

    // Persist collapsed state
    useEffect(() => {
        localStorage.setItem('todox_collapsed_projects', JSON.stringify(collapsedProjects));
    }, [collapsedProjects]);

    // Desktop notifications pour les nouvelles AppNotifications
    const appNotifsInitializedRef = useRef(false);
    const prevUnreadNotifIdsRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        const myUnread = appNotifications.filter(n => n.toUserId === currentUser && !n.readAt);
        const myUnreadIds = new Set(myUnread.map(n => n.id));
        if (!appNotifsInitializedRef.current) {
            prevUnreadNotifIdsRef.current = myUnreadIds;
            appNotifsInitializedRef.current = true;
            return;
        }
        for (const notif of myUnread) {
            if (!prevUnreadNotifIdsRef.current.has(notif.id) && notificationsEnabled) {
                window.electronAPI?.sendNotification('To-Do X', notif.message, `review-${notif.id}`, notif.leaveRequestId);
                if (notificationSettings.sound && notificationSettings.soundFile) {
                    playSoundFile(notificationSettings.soundFile).catch(() => {});
                }
            }
        }
        prevUnreadNotifIdsRef.current = myUnreadIds;
    }, [appNotifications, currentUser]);

    // Écouter l'event custom déclenché depuis TitleBar (clic sur notif)
    const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const handleOpenTaskById = useCallback((taskId: string) => {
        const task = tasks.find(t => t.id === taskId);
        if (!task) return;
        // Si la tâche est dans le Kanban (pas done), naviguer et mettre en surbrillance
        if (task.status !== 'done') {
            setActiveView('kanban');
        } else {
            setActiveView('terminées');
        }
        setHighlightedTaskId(taskId);
        if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
        highlightTimeoutRef.current = setTimeout(() => setHighlightedTaskId(null), 3500);
    }, [tasks, setHighlightedTaskId]);
    useEffect(() => {
        const handler = (e: Event) => {
            const taskId = (e as CustomEvent<{ taskId: string }>).detail?.taskId;
            if (taskId) handleOpenTaskById(taskId);
        };
        window.addEventListener('todox:openTask', handler);
        return () => window.removeEventListener('todox:openTask', handler);
    }, [handleOpenTaskById]);

    // Ouvrir l'onglet Congés, sur une demande précise si on la connaît : notification de congé
    // dans l'application, ou notification Windows (transmise par le processus principal)
    const [leaveFocus, setLeaveFocus] = useState<LeaveFocus | null>(null);
    useEffect(() => {
        const open = (leaveId?: string | null) => {
            setActiveView('conges');
            if (leaveId) setLeaveFocus({ id: leaveId, nonce: Date.now() });
        };
        const handler = (e: Event) => open((e as CustomEvent<{ leaveId?: string } | null>).detail?.leaveId);
        window.addEventListener('todox:openLeaves', handler);
        const off = window.electronAPI?.onOpenLeave?.(open);
        return () => { window.removeEventListener('todox:openLeaves', handler); off?.(); };
    }, []);

    // Ouvrir une tâche en mode modal centré (depuis le dashboard)
    useEffect(() => {
        const handler = (e: Event) => {
            const taskId = (e as CustomEvent<{ taskId: string }>).detail?.taskId;
            const task = tasks.find(t => t.id === taskId);
            if (task) setCenteredTask(task);
        };
        window.addEventListener('todox:openTaskModal', handler);
        return () => window.removeEventListener('todox:openTaskModal', handler);
    }, [tasks]);

    // Import/Export Handlers
    const handleExport = () => {
        const dataStr = JSON.stringify({ tasks: tasks.filter(t => !t.deletedAt), directories, projectHistory, users }, null, 2);
        const blob = new Blob([dataStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `todox_export_${todayISO()}.json`;
        link.click();
    };

    const handleImportClick = () => importFileRef.current?.click();

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // VALIDATION CRITIQUE: L'import ne peut pas se faire sans utilisateur connecté
        if (!currentUser || currentUser === "unassigned") {
            alertModal("Erreur : Vous devez être connecté pour importer des tâches");
            return;
        }

        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const result = ev.target?.result as string;
                if (!result) return;
                const parsed = JSON.parse(result) as StoredDataRaw;
                const state = useStore.getState();
                const { setTasks, setDirectories, setProjectHistory } = state;
                if (Array.isArray(parsed.users)) {
                    const importedUsers = new Map(parsed.users.map(user => [user.id, user]));
                    for (const user of state.users) importedUsers.set(user.id, user);
                    state.setUsers([...importedUsers.values()]);
                }

                // Récupérer les données existantes pour le merge
                const existingTasks = state.tasks;
                const existingDirectories = state.directories;
                const existingProjectHistory = state.projectHistory;
                const importerUserId = currentUser; // Plus besoin de fallback, déjà validé

                // Migrer et merger les tâches importées
                if (parsed.tasks) {
                    // Créer un Set des IDs existants pour éviter les doublons
                    const existingTaskIds = new Set(existingTasks.map(t => t.id));

                    const migratedTasks: Task[] = parsed.tasks
                        .map((t) => migrateTask(t, { fallbackUser: importerUserId }))
                        .filter((t) => !existingTaskIds.has(t.id))
                        .map((t) => ({
                            ...t,
                            // Attribuer l'utilisateur actuel comme créateur et assigné des tâches importées
                            createdBy: importerUserId,
                            assignedTo: [importerUserId],
                        }));

                    // Merger avec les tâches existantes
                    setTasks([...existingTasks, ...migratedTasks]);
                }

                // Merger les directories (sans écraser les existants)
                if (parsed.directories) {
                    setDirectories({ ...existingDirectories, ...parsed.directories });
                }

                // Merger l'historique des projets (sans doublons)
                if (parsed.projectHistory) {
                    const mergedHistory = [...new Set([...existingProjectHistory, ...parsed.projectHistory])];
                    setProjectHistory(mergedHistory);
                }

                // Note: On ne touche PAS aux users - ils sont gérés localement

                alertModal(`Import réussi ! ${parsed.tasks?.length || 0} tâche(s) importée(s) et fusionnée(s).`);
            } catch (error) {
                devError("Import error:", error);
                alertModal("Erreur d'import : fichier JSON invalide");
            }
        };
        reader.readAsText(file);
    };

    const handleContextMenu = (e: React.MouseEvent, task: Task) => {
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY, task });
    };

    const handleProjectClick = (projectName: string) => {
        setFilterProject(filterProject === projectName ? "all" : projectName);
    };

    // === NOTIFICATIONS SYSTÈME ===
    useNotifications();
    useLeaveReminder(notificationsEnabled);

    // === OUTLOOK SYNC ===
    const { fetchOutlookEvents, icsExportPath, icsViewPath, icsServerUrl } = useOutlookSync();

    // === KEYBOARD SHORTCUTS ===

    // Détection d'un modal/panel ouvert (pour désactiver certains raccourcis)
    const isAnyModalOpen =
        showDirPanel ||
        showArchivePanel ||
        showTaskArchivePanel ||
        showUsersPanel ||
        showAccountPanel ||
        showWeeklyReportPanel ||
        showProjectsListPanel ||
        showAdminProjectsPanel ||
        showHelpPanel ||
        !!whatsNew ||
        showNotificationsPanel ||
        showThemesPanel ||
        showOutlookPanel ||
        showClaudePanel ||
        contextMenu !== null;

    // Callbacks pour les raccourcis clavier
    const shortcutsCallbacks: ShortcutsContextValue = {
        focusQuickAdd: () => {
            setQuickAddTrigger(t => t + 1);
        },

        focusSearch: () => {
            setShowSearch(true);
            // Focus après un micro-délai pour que l'input soit rendu
            setTimeout(() => searchInputRef.current?.focus(), 0);
        },

        openExport: () => {
            handleExport();
        },

        closeModals: () => {
            // Fermer tous les modaux/panels
            setShowDirPanel(false);
            setShowArchivePanel(false);
            setShowTaskArchivePanel(false);
            setShowUsersPanel(false);
            setShowAccountPanel(false);
            setShowWeeklyReportPanel(false);
            setShowProjectsListPanel(false);
            setShowAdminProjectsPanel(false);
            setShowClaudePanel(false);
            setShowHelpPanel(false);
            setShowNotificationsPanel(false);
            setShowSearch(false);
            setContextMenu(null);
        },

        openArchives: () => {
            setShowTaskArchivePanel(true);
        },

        openProjects: () => {
            setShowProjectsListPanel(true);
        },

        openHelp: () => {
            setShowHelpPanel(true);
        },
    };

    // Activer les raccourcis (hook qui gère tout)
    const { shortcuts } = useDefaultShortcuts(shortcutsCallbacks, isAnyModalOpen);

    return (
        <ShortcutsProvider value={shortcutsCallbacks}>
        <div className="flex h-full min-h-0 w-full flex-col bg-transparent text-theme-primary font-sans selection:bg-purple-500/30">
            {/* HEADER PREMIUM */}
            <KanbanHeaderPremium
                filterProject={filterProject}
                onProjectClick={handleProjectClick}
                onArchiveProject={archiveProject}
                onRenameProject={renameProject}
                onOpenWeeklyReport={() => setShowWeeklyReportPanel(true)}
                onOpenAccount={() => setShowAccountPanel(true)}
                onOpenUsers={() => setShowUsersPanel(true)}
                mentionCount={mentionCount}
                onOpenNotifications={() => {
                    setShowNotificationsPanel(true);
                }}
                notificationsEnabled={notificationsEnabled}
                onToggleNotifications={() => {
                    const next = !notificationsEnabled;
                    setNotificationsEnabled(next);
                    localStorage.setItem('todox_notif_enabled', String(next));
                }}
                onOpenThemes={() => setShowThemesPanel(true)}
                onOpenArchive={() => setShowArchivePanel(true)}
                onOpenDirPanel={() => setShowDirPanel(true)}
                onOpenProjectsList={() => setShowProjectsListPanel(true)}
                isAdmin={users.find(u => u.id === currentUser)?.role === 'admin'}
                onOpenAdminProjects={() => setShowAdminProjectsPanel(true)}
                onOpenTaskArchive={() => setShowTaskArchivePanel(true)}
                onExport={handleExport}
                onImport={handleImportClick}
                onOpenHelp={() => setShowHelpPanel(true)}
                onOpenWhatsNew={latestWhatsNew() ? () => setWhatsNew(latestWhatsNew()) : undefined}
                onOpenTemplates={() => setShowTemplatesPanel(true)}
                onOpenOutlook={() => setShowOutlookPanel(true)}
                onOpenClaude={window.electronAPI?.claude ? () => setShowClaudePanel(true) : undefined}
                activeView={activeView}
                onViewChange={setActiveView}
                filterSearch={filterSearch}
                onSearchChange={setFilterSearch}
                searchInputRef={searchInputRef}
                quickAddRef={quickAddRef}
                triggerOpenQuickAdd={quickAddTrigger}
                triggerOpenWithProject={quickAddWithProject ?? undefined}
                showSearch={showSearch}
                onOpenSearch={shortcutsCallbacks.focusSearch}
            />

            {/* Bandeau mode consultation */}
            {isReadOnly && (() => {
                const viewedUser = users.find(u => u.id === viewAsUser);
                const firstName = viewedUser?.name?.split(' ')[0] ?? viewAsUser;
                return (
                    <div className="flex items-center justify-center gap-2 px-4 py-1.5 border-b border-amber-500/25 bg-amber-500/8 text-amber-300 text-xs select-none">
                        <span className="font-semibold uppercase tracking-wider text-amber-400/70 text-[10px]">Consultation</span>
                        <span className="text-amber-300/50">·</span>
                        <span>Vous visualisez les données de <strong className="text-amber-200">{firstName}</strong> — modifications désactivées</span>
                    </div>
                );
            })()}

            {/* MAIN CONTENT */}
            <ErrorBoundary name="KanbanBoard">
              <Suspense fallback={null}>
                {activeView === 'kanban' ? (
                    <KanbanBoard
                        grouped={grouped}
                        collapsedProjects={collapsedProjects}
                        onDragStartProject={isReadOnly ? () => {} : handleDragStartProject}
                        onDragStartTask={isReadOnly ? () => {} : handleDragStart}
                        onDrop={isReadOnly ? () => {} : handleDrop}
                        onClickTask={isReadOnly ? () => {} : (task) => setContextMenu({ x: window.innerWidth, y: 48, task })}
                        onContextMenuTask={isReadOnly ? () => {} : handleContextMenu}
                        onContextMenuProject={isReadOnly ? undefined : (project) => setQuickAddWithProject(prev => ({ count: (prev?.count ?? 0) + 1, project }))}
                        onSetProjectDirectory={() => setShowDirPanel(true)}
                        onDragOverTask={isReadOnly ? () => {} : handleDragOverTask}
                        onDropOnTask={isReadOnly ? () => {} : handleDropOnTask}
                        onDragLeaveTask={isReadOnly ? () => {} : handleDragLeaveTask}
                        dropIndicator={isReadOnly ? null : dropIndicator}
                        nestTarget={isReadOnly ? null : nestTarget}
                    />
                ) : activeView === 'timeline' ? (
                    <ErrorBoundary name="TimelineView">
                        <TimelineView
                            filteredTasks={filteredTasks}
                            onTaskClick={isReadOnly ? () => {} : (task, x, y) => setContextMenu({ x, y, task })}
                            icsExportPath={isReadOnly ? icsViewPath : icsExportPath}
                            selectedUserId={filterUser !== 'all' ? filterUser : undefined}
                            onRefreshOutlook={isReadOnly ? undefined : fetchOutlookEvents}
                            readOnly={isReadOnly}
                        />
                    </ErrorBoundary>
                ) : activeView === 'terminées' ? (
                    <TermineesView
                        onTaskClick={isReadOnly ? () => {} : (task, x, y) => setContextMenu({ x, y, task })}
                        readOnly={isReadOnly}
                    />
                ) : activeView === 'pointage' ? (
                    <ErrorBoundary name="TimesheetView">
                        <TimesheetView />
                    </ErrorBoundary>
                ) : activeView === 'conges' ? (
                    <ErrorBoundary name="LeavesView">
                        <LeavesView focus={leaveFocus} />
                    </ErrorBoundary>
                ) : (
                    <ErrorBoundary name="DashboardView">
                        <DashboardView />
                    </ErrorBoundary>
                )}
              </Suspense>
            </ErrorBoundary>

            {/* MODALS & PANELS */}
            <ErrorBoundary name="Modals">
            {contextMenu && (
                <ErrorBoundary name="TaskEditPanel">
                    <TaskEditPanel
                        task={contextMenu.task}
                        position={contextMenu.x !== null && contextMenu.y !== null ? { x: contextMenu.x, y: contextMenu.y } : { x: 0, y: 0 }}
                        onClose={() => setContextMenu(null)}
                    />
                </ErrorBoundary>
            )}
            {centeredTask && createPortal(
                <div
                    className="fixed inset-0 z-[99998] flex items-center justify-center"
                    style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(2px)' }}
                    onMouseDown={(e) => { if (e.target === e.currentTarget) setCenteredTask(null); }}
                >
                    <div className="w-[min(1200px,90vw)] max-h-[90vh] overflow-y-auto" onMouseDown={e => e.stopPropagation()}>
                        <TaskCard
                            task={centeredTask}
                            onDragStart={() => {}}
                            onClick={() => {}}
                            onContextMenu={(e, task) => {
                                setCenteredTask(null);
                                setContextMenu({ x: e.clientX, y: e.clientY, task });
                            }}
                            onSetProjectDirectory={() => {}}
                        />
                    </div>
                </div>,
                document.body
            )}

            {/* Suspense partagé : ces panneaux sont chargés à la demande (React.lazy, voir
                imports en haut du fichier) et ne s'affichent jamais plusieurs à la fois. */}
            <Suspense fallback={null}>
            {showWeeklyReportPanel && (
                <ErrorBoundary name="WeeklyReportModal">
                    <WeeklyReportModal
                        onClose={() => setShowWeeklyReportPanel(false)}
                    />
                </ErrorBoundary>
            )}

            {showArchivePanel && (
                <ArchivePanel
                    onClose={() => setShowArchivePanel(false)}
                />
            )}

            {showTaskArchivePanel && (
                <TaskArchivePanel
                    onClose={() => setShowTaskArchivePanel(false)}
                />
            )}

            {showDirPanel && (
                <ProjectDirs
                    onClose={() => setShowDirPanel(false)}
                />
            )}

            {showProjectsListPanel && (
                <ProjectsListPanel
                    onClose={() => setShowProjectsListPanel(false)}
                />
            )}

            {showAdminProjectsPanel && (
                <AdminProjectsPanel
                    onClose={() => setShowAdminProjectsPanel(false)}
                />
            )}

            {showUsersPanel && (
                <UsersPanel
                    onClose={() => setShowUsersPanel(false)}
                />
            )}

            {showAccountPanel && (
                <AccountPanel
                    onClose={() => setShowAccountPanel(false)}
                />
            )}

            {whatsNew && <WhatsNewModal entry={whatsNew} onClose={closeWhatsNew} />}

            {showHelpPanel && (
                <ShortcutsHelpPanel
                    onClose={() => setShowHelpPanel(false)}
                    shortcuts={shortcuts}
                />
            )}

            {showNotificationsPanel && (
                <NotificationsPanel
                    onClose={() => setShowNotificationsPanel(false)}
                />
            )}

            {showThemesPanel && (
                <ThemePanel
                    onClose={() => setShowThemesPanel(false)}
                />
            )}

            {showTemplatesPanel && (
                <TemplatesPanel
                    onClose={() => setShowTemplatesPanel(false)}
                />
            )}

            {showOutlookPanel && (
                <OutlookPanel
                    onClose={() => setShowOutlookPanel(false)}
                    onSyncNow={fetchOutlookEvents}
                    icsExportPath={icsExportPath}
                    icsServerUrl={icsServerUrl}
                />
            )}

            {showClaudePanel && (
                <ClaudePanel onClose={() => setShowClaudePanel(false)} />
            )}
            </Suspense>

            {/* Sélecteur de réviseurs — s'ouvre quand une tâche passe en révision sans réviseur (action locale uniquement) */}
            {pendingReviewDialogTaskId && (
                <ReviewerPickerDialog
                    taskId={pendingReviewDialogTaskId}
                    onConfirm={(reviewerIds) => {
                        setReviewers(pendingReviewDialogTaskId, reviewerIds);
                        setPendingReviewDialogTaskId(null);
                    }}
                    onDismiss={() => setPendingReviewDialogTaskId(null)}
                />
            )}
            </ErrorBoundary>

            <RightSidebar />

            {/* Hidden File Input for Import */}
            <input
                type="file"
                ref={importFileRef}
                className="hidden"
                accept=".json"
                onChange={handleFileChange}
            />
            <ConfirmModalHost />
        </div>
        </ShortcutsProvider>
    );
}
