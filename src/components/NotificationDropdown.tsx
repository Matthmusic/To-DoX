import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Bell, CheckCircle2, RotateCcw, Eye, Clock, CheckCheck, Trash2, MessageCircle, AtSign, CalendarOff, CalendarCheck, CalendarX, CalendarMinus } from "lucide-react";
import useStore from "../store/useStore";
import { useShallow } from 'zustand/react/shallow';
import type { AppNotification } from "../types";

interface NotificationDropdownProps {
    onClose: () => void;
    onTaskClick: (taskId: string) => void;
    anchorRef: React.RefObject<HTMLElement | null>;
}

function getNotifIcon(type: AppNotification["type"]) {
    switch (type) {
        case "review_requested": return <Eye className="h-3.5 w-3.5 text-violet-400" />;
        case "review_validated": return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />;
        case "review_rejected":  return <RotateCcw className="h-3.5 w-3.5 text-amber-400" />;
        case "review_stale":     return <Clock className="h-3.5 w-3.5 text-orange-400" />;
        case "comment_mention":  return <AtSign className="h-3.5 w-3.5 text-cyan-400" />;
        case "comment_added":    return <MessageCircle className="h-3.5 w-3.5 text-sky-400" />;
        case "leave_requested":  return <CalendarOff className="h-3.5 w-3.5 text-violet-400" />;
        case "leave_approved":   return <CalendarCheck className="h-3.5 w-3.5 text-emerald-400" />;
        case "leave_refused":    return <CalendarX className="h-3.5 w-3.5 text-rose-400" />;
        case "leave_cancelled":  return <CalendarMinus className="h-3.5 w-3.5 text-amber-400" />;
    }
}

function timeAgo(ts: number): string {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "à l'instant";
    if (mins < 60) return `il y a ${mins} min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `il y a ${hours}h`;
    const days = Math.floor(hours / 24);
    return `il y a ${days}j`;
}

export function NotificationDropdown({ onClose, onTaskClick, anchorRef }: NotificationDropdownProps) {
    const { currentUser, appNotifications, markNotificationRead, markAllNotificationsRead, deleteNotificationForUser } = useStore(useShallow((s) => ({ currentUser: s.currentUser, appNotifications: s.appNotifications, markNotificationRead: s.markNotificationRead, markAllNotificationsRead: s.markAllNotificationsRead, deleteNotificationForUser: s.deleteNotificationForUser })));
    const dropdownRef = useRef<HTMLDivElement>(null);

    const myNotifs = appNotifications
        .filter(n => n.toUserId === currentUser && !(n.deletedBy ?? []).includes(currentUser ?? ''))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 50);

    const unreadCount = myNotifs.filter(n => !n.readAt).length;

    // Centré sous la cloche
    const pos = anchorRef.current?.getBoundingClientRect();
    const top = pos ? pos.bottom + 6 : 48;
    const bellCenterX = pos ? pos.left + pos.width / 2 : window.innerWidth / 2;

    useEffect(() => {
        function handleClick(e: MouseEvent) {
            if (
                dropdownRef.current?.contains(e.target as Node) ||
                anchorRef.current?.contains(e.target as Node)
            ) return;
            onClose();
        }
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, [onClose, anchorRef]);

    return createPortal(
        <div
            ref={dropdownRef}
            className="fixed z-[99998] flex flex-col rounded-2xl border border-[rgba(var(--overlay-rgb),0.15)] shadow-2xl overflow-hidden"
            style={{
                top,
                left: bellCenterX,
                transform: 'translateX(-50%)',
                width: 'min(calc(100vw - 2rem), 30rem)',
                maxHeight: '60vh',
                backgroundColor: '#0f1629',
            }}
        >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[rgba(var(--overlay-rgb),0.1)] px-4 py-3">
                <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-violet-400" />
                    <span className="text-sm font-bold text-theme-primary">Notifications</span>
                    {unreadCount > 0 && (
                        <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-theme-primary">
                            {unreadCount}
                        </span>
                    )}
                </div>
                {unreadCount > 0 && currentUser && (
                    <button
                        onClick={() => markAllNotificationsRead(currentUser)}
                        className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-slate-400 transition hover:bg-[rgba(var(--overlay-rgb),0.05)] hover:text-[rgb(var(--overlay-rgb))]"
                        title="Tout marquer comme lu"
                        aria-label="Tout marquer comme lu"
                    >
                        <CheckCheck className="h-3 w-3" />
                        Tout lire
                    </button>
                )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-track-transparent scrollbar-thumb-[rgba(var(--overlay-rgb),0.1)]">
                {myNotifs.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-10 text-slate-500">
                        <Bell className="h-8 w-8 opacity-30" />
                        <span className="text-sm">Aucune notification</span>
                    </div>
                ) : (
                    myNotifs.map(notif => (
                        <div
                            key={notif.id}
                            className={`group flex items-start gap-3 px-4 py-3 border-b border-[rgba(var(--overlay-rgb),0.05)] transition hover:bg-[rgba(var(--overlay-rgb),0.05)] ${!notif.readAt ? "bg-[rgba(var(--overlay-rgb),0.03)]" : ""}`}
                        >
                            <div className="mt-0.5 flex-shrink-0">
                                {getNotifIcon(notif.type)}
                            </div>
                            <button
                                onClick={() => {
                                    markNotificationRead(notif.id);
                                    if (notif.type.startsWith('leave_')) window.dispatchEvent(new CustomEvent('todox:openLeaves', { detail: { leaveId: notif.leaveRequestId } }));
                                    else if (notif.taskId) onTaskClick(notif.taskId);
                                    onClose();
                                }}
                                className="flex-1 min-w-0 text-left"
                            >
                                <p className={`text-xs leading-snug ${!notif.readAt ? "text-theme-primary font-semibold" : "text-slate-300"}`}>
                                    {notif.message}
                                </p>
                                <span className="text-[10px] text-slate-500 mt-0.5 block">
                                    {timeAgo(notif.createdAt)}
                                </span>
                            </button>
                            <div className="flex items-center gap-1 flex-shrink-0">
                                {!notif.readAt && (
                                    <div className="mt-1.5 h-2 w-2 rounded-full bg-violet-400" />
                                )}
                                {currentUser && (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            deleteNotificationForUser(notif.id, currentUser);
                                        }}
                                        className="p-1.5 rounded hover:bg-rose-400/15 text-slate-500 hover:text-rose-400 transition opacity-0 group-hover:opacity-100"
                                        title="Supprimer cette notification"
                                        aria-label="Supprimer cette notification"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>,
        document.body
    );
}
