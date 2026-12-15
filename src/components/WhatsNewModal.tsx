import { useEffect, useRef, useState } from "react";
import { RotateCcw, Sparkles, X } from "lucide-react";
import type { WhatsNewEntry } from "../whatsNew";

/** Vidéo « Nouveautés » : lancée au premier démarrage après une mise à jour, ou depuis le menu. */
export function WhatsNewModal({ entry, onClose }: { entry: WhatsNewEntry; onClose: () => void }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [ended, setEnded] = useState(false);
    const [failed, setFailed] = useState(false); // vidéo illisible : message au lieu de l'image

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const replay = () => {
        const v = videoRef.current;
        if (!v) return;
        v.currentTime = 0;
        setEnded(false);
        v.play().catch(() => {});
    };

    return (
        <div
            className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
            role="dialog"
            aria-label={`Nouveautés de To-DoX ${entry.version}`}
        >
            <div style={{ width: "min(96vw, calc((100vh - 150px) * 16 / 9))" }} className="flex flex-col overflow-hidden rounded-2xl border border-[rgba(var(--overlay-rgb),0.2)] bg-theme-secondary shadow-2xl">
                <div className="flex items-center gap-2 px-5 py-3">
                    <Sparkles className="h-4 w-4 text-cyan-300" />
                    <span className="text-sm font-semibold text-slate-100">Nouveautés de To-DoX {entry.version}</span>
                    <button type="button" className="ml-auto rounded-lg p-1.5 text-slate-300 transition hover:bg-[rgba(var(--overlay-rgb),0.1)] hover:text-white" onClick={onClose} aria-label="Fermer">
                        <X className="h-4 w-4" />
                    </button>
                </div>
                {failed ? (
                    <div className="flex aspect-video w-full items-center justify-center bg-black text-sm text-slate-300">La vidéo n'a pas pu être lue.</div>
                ) : (
                <video
                    ref={videoRef}
                    src={entry.video}
                    className="aspect-video w-full bg-black"
                    autoPlay
                    muted
                    playsInline
                    controls
                    onEnded={() => setEnded(true)}
                    onError={() => setFailed(true)}
                />
                )}
                <div className="flex items-center justify-end gap-2 px-5 py-3">
                    {ended && (
                        <button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(var(--overlay-rgb),0.2)] bg-[rgba(var(--overlay-rgb),0.05)] px-4 py-2 text-sm text-slate-200 transition hover:bg-[rgba(var(--overlay-rgb),0.1)]" onClick={replay}>
                            <RotateCcw className="h-3.5 w-3.5" />Revoir
                        </button>
                    )}
                    <button type="button" className="rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:brightness-110" onClick={onClose}>
                        {ended || failed ? "Fermer" : "Passer"}
                    </button>
                </div>
            </div>
        </div>
    );
}
