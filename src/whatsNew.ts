// Vidéos « Nouveautés » : une entrée par version qui en a une (fichiers dans public/whats-new/).
// Les préversions (2.8.7-dev.1…) montrent la vidéo de leur version de base.
// Les vidéos sont générées avec scripts/whats-new/ (voir son README).
export type WhatsNewEntry = { version: string; video: string };

const ENTRIES: WhatsNewEntry[] = [
  { version: '2.8.7', video: 'whats-new/2.8.7.webm' },
];

export const baseVersion = (v: string) => v.replace(/-.*$/, '');

export function whatsNewFor(version: string): WhatsNewEntry | null {
  return ENTRIES.find((e) => e.version === baseVersion(version)) ?? null;
}

/** La vidéo la plus récente, pour « Quoi de neuf » dans le menu */
export const latestWhatsNew = (): WhatsNewEntry | null => ENTRIES[ENTRIES.length - 1] ?? null;
