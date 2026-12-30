import { useEffect } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";

import { localeTag } from "@/i18n";
import { useStores } from "@/stores/context";

/** Format compact d'un nombre de tokens : 1 234 → « 1,2 k », 1 200 000 → « 1,2 M ». */
function fmtCompact(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

/**
 * Pastille discrète affichant les tokens déjà consommés **sur le modèle
 * actuellement utilisé** (choix de la conversation, sinon défaut). Rapproche la
 * conso self-service (`GET /api/v1/me/usage`, agrégée par modèle) du sélecteur.
 * Se recharge à chaque fin de tour ; masquée tant qu'aucune conso n'est connue.
 */
export const ModelUsageBadge = observer(function ModelUsageBadge() {
  const { t, i18n } = useTranslation("chat");
  const locale = localeTag(i18n.language);
  const { chat, models, usage } = useStores();

  // Recharge la conso à l'ouverture et à chaque fin de génération.
  useEffect(() => {
    if (!chat.loading) void usage.load();
  }, [chat.loading, usage]);

  const key = models.resolve(chat.model);
  const modelId = models.find(key)?.model_id ?? "";
  const idLower = modelId.toLowerCase();

  // Le backend agrège par nom de modèle rendu par le provider ; on tolère les
  // petites divergences (variante datée) par inclusion dans un sens ou l'autre.
  const used = (usage.summary?.by_model ?? [])
    .filter((b) => {
      const k = b.key.toLowerCase();
      return idLower !== "" && (k === idLower || k.includes(idLower) || idLower.includes(k));
    })
    .reduce((sum, b) => sum + b.total_tokens, 0);

  if (!modelId || used <= 0) return null;

  return (
    <span
      title={t("model.usedTitle")}
      className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground/70"
    >
      {t("model.used", { tokens: fmtCompact(used, locale) })}
    </span>
  );
});
