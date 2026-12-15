// Vidéos « Nouveautés » : une entrée par version qui en a une (fichiers dans public/whats-new/).
// Les préversions (2.8.7-dev.1…) montrent la vidéo de leur version de base.
// Les vidéos sont générées avec scripts/whats-new/ (voir son README).
export type WhatsNewEntry = { version: string; video: string };

const ENTRIES: WhatsNewEntry[] = [
  { version: '2.8.7', video: 'whats-new/2.8.7.webm' },
  // Même contenu que la 2.8.7 (l'ouverture automatique de la 2.8.7 ne s'est pas faite chez tout le monde)
  { version: '2.8.8', video: 'whats-new/2.8.8.webm' },
];

export const baseVersion = (v: string) => v.replace(/-.*$/, '');

export function whatsNewFor(version: string): WhatsNewEntry | null {
  return ENTRIES.find((e) => e.version === baseVersion(version)) ?? null;
}

/** La vidéo la plus récente, pour « Quoi de neuf » dans le menu */
export const latestWhatsNew = (): WhatsNewEntry | null => ENTRIES[ENTRIES.length - 1] ?? null;
