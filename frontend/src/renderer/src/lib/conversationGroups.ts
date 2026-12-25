// Regroupement des conversations par ancienneté (façon Claude Desktop) :
// Aujourd'hui / Hier / 7 derniers jours / Plus ancien. Fonction pure et testable.

export interface Dated {
  updatedAt?: number;
}

export type ConversationGroupKey = "today" | "yesterday" | "week" | "older";

export interface ConversationGroup<T> {
  /** Clé stable de tranche temporelle ; le libellé est traduit côté UI. */
  key: ConversationGroupKey;
  items: T[];
}

const DAY_MS = 86_400_000;

/** Trie par `updatedAt` décroissant et répartit en tranches temporelles non vides. */
export function groupConversationsByDate<T extends Dated>(
  conversations: T[],
  now: number = Date.now(),
): ConversationGroup<T>[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const t0 = startOfToday.getTime();

  const today: T[] = [];
  const yesterday: T[] = [];
  const week: T[] = [];
  const older: T[] = [];

  for (const c of [...conversations].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))) {
    const u = c.updatedAt ?? 0;
    if (u >= t0) today.push(c);
    else if (u >= t0 - DAY_MS) yesterday.push(c);
    else if (u >= t0 - 7 * DAY_MS) week.push(c);
    else older.push(c);
  }

  const groups: ConversationGroup<T>[] = [];
  if (today.length) groups.push({ key: "today", items: today });
  if (yesterday.length) groups.push({ key: "yesterday", items: yesterday });
  if (week.length) groups.push({ key: "week", items: week });
  if (older.length) groups.push({ key: "older", items: older });
  return groups;
}
