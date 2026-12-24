import { describe, expect, it } from "vitest";

import { groupConversationsByDate } from "@/lib/conversationGroups";

// Référence : 2026-06-15 12:00 (midi) pour des tranches déterministes.
const NOW = new Date("2026-06-15T12:00:00").getTime();
const at = (iso: string) => ({ id: iso, updatedAt: new Date(iso).getTime() });

describe("groupConversationsByDate", () => {
  it("répartit dans Aujourd'hui / Hier / 7 derniers jours / Plus ancien", () => {
    const convs = [
      at("2026-06-15T09:00:00"), // aujourd'hui
      at("2026-06-14T23:00:00"), // hier
      at("2026-06-11T10:00:00"), // dans les 7 jours
      at("2026-05-01T10:00:00"), // plus ancien
    ];
    const groups = groupConversationsByDate(convs, NOW);
    expect(groups.map((g) => g.label)).toEqual([
      "Aujourd'hui",
      "Hier",
      "7 derniers jours",
      "Plus ancien",
    ]);
  });

  it("n'inclut que les tranches non vides", () => {
    const groups = groupConversationsByDate([at("2026-06-15T08:00:00")], NOW);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("Aujourd'hui");
  });

  it("trie par updatedAt décroissant à l'intérieur d'une tranche", () => {
    const a = at("2026-06-15T08:00:00");
    const b = at("2026-06-15T10:00:00");
    const groups = groupConversationsByDate([a, b], NOW);
    expect(groups[0].items.map((c) => c.id)).toEqual([b.id, a.id]);
  });

  it("updatedAt manquant → Plus ancien", () => {
    const groups = groupConversationsByDate<{ id: string; updatedAt?: number }>(
      [{ id: "x" }],
      NOW,
    );
    expect(groups[0].label).toBe("Plus ancien");
  });
});
