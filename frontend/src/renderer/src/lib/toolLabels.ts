// Correspondance nom d'outil backend -> libellé lisible affiché pendant le flux.
import i18n from "@/i18n";

const KNOWN = new Set([
  "search_knowledge_base",
  "generate_diagram",
  "generate_adr",
  "generate_architecture",
  "design_database",
  "security_checklist",
  "analyze_dependencies",
  "save_decision",
  "recall_decisions",
]);

export function toolLabel(name: string): string {
  if (KNOWN.has(name)) return i18n.t(`chat:toolLabels.${name}`);
  return i18n.t("chat:toolLabels.fallback", { name });
}
