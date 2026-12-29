import type { TFunction } from "i18next";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MdAdd, MdDeleteOutline, MdStar, MdStarOutline } from "react-icons/md";

import {
  addCustomModel,
  ApiError,
  getModels,
  removeCustomModel,
  setDefaultModel,
  setModelEnabled,
} from "@/api/client";
import type { AdminModels, ModelItem, ProviderGroup } from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import { Drawer } from "@/components/radix/Drawer";
import { Switch } from "@/components/radix/Switch";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, Card, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";

export function ModelsPage() {
  const { t } = useTranslation("models");
  const { notify } = useToast();
  const { can } = usePermissions();
  const canManage = can("models:manage");

  const [data, setData] = useState<AdminModels | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Tiroir d'ajout d'un modèle custom (provider pré-sélectionné).
  const [addProvider, setAddProvider] = useState<string | null>(null);
  const [addId, setAddId] = useState("");
  const [addLabel, setAddLabel] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);

  const [toRemove, setToRemove] = useState<ModelItem | null>(null);

  const refresh = useCallback(async () => {
    try {
      setData(await getModels());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : t("errors.load"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const defaultKey = data?.default ?? null;

  const act = useCallback(
    async (fn: () => Promise<void>, okMsg: string) => {
      try {
        await fn();
        notify(okMsg);
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : t("errors.action"), "error");
      }
    },
    [notify, refresh, t],
  );

  const toggle = (m: ModelItem) =>
    void act(
      () => setModelEnabled(m.provider, m.model_id, !m.enabled),
      t(m.enabled ? "toast.disabled" : "toast.enabled", { name: m.label }),
    );

  const makeDefault = (m: ModelItem) =>
    void act(() => setDefaultModel(m.provider, m.model_id), t("toast.default", { name: m.label }));

  async function submitAdd(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!addProvider || !addId.trim()) return;
    setAddBusy(true);
    setAddError(null);
    try {
      await addCustomModel(addProvider, addId.trim(), addLabel.trim() || null);
      notify(t("toast.added", { name: addLabel.trim() || addId.trim() }));
      setAddProvider(null);
      setAddId("");
      setAddLabel("");
      await refresh();
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : t("errors.action"));
    } finally {
      setAddBusy(false);
    }
  }

  const openAdd = (provider: string) => {
    setAddProvider(provider);
    setAddId("");
    setAddLabel("");
    setAddError(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      {loadError && <ErrorText message={loadError} />}

      {data?.providers.map((group) => (
        <ProviderCard
          key={group.provider}
          group={group}
          defaultKey={defaultKey}
          canManage={canManage}
          onToggle={toggle}
          onDefault={makeDefault}
          onAdd={() => openAdd(group.provider)}
          onRemove={setToRemove}
          t={t}
        />
      ))}

      {/* --- Ajout d'un modèle custom --- */}
      <Drawer
        open={addProvider !== null}
        onOpenChange={(o) => {
          if (!o) setAddProvider(null);
        }}
        title={t("add.title")}
        description={addProvider ? t("add.subtitle", { provider: addProvider }) : ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddProvider(null)}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="add-model-form" disabled={addBusy || !addId.trim()}>
              {addBusy ? t("add.submitting") : t("add.submit")}
            </Button>
          </>
        }
      >
        <form id="add-model-form" onSubmit={submitAdd} className="space-y-4">
          <Field label={t("add.idLabel")} htmlFor="add-model-id">
            <Input
              id="add-model-id"
              value={addId}
              onChange={(e) => setAddId(e.target.value)}
              placeholder={t("add.idPlaceholder")}
            />
            <p className="mt-1.5 text-xs text-muted-foreground">{t("add.idHelp")}</p>
          </Field>
          <Field label={t("add.labelLabel")} htmlFor="add-model-label">
            <Input
              id="add-model-label"
              value={addLabel}
              onChange={(e) => setAddLabel(e.target.value)}
              placeholder={t("add.labelPlaceholder")}
            />
          </Field>
          <ErrorText message={addError} />
        </form>
      </Drawer>

      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(o) => {
          if (!o) setToRemove(null);
        }}
        title={t("remove.title")}
        description={toRemove ? t("remove.description", { name: toRemove.label }) : ""}
        confirmLabel={t("actions.remove")}
        destructive
        onConfirm={() => {
          if (toRemove) {
            void act(
              () => removeCustomModel(toRemove.provider, toRemove.model_id),
              t("toast.removed", { name: toRemove.label }),
            );
          }
          setToRemove(null);
        }}
      />
    </div>
  );
}

function ProviderCard({
  group,
  defaultKey,
  canManage,
  onToggle,
  onDefault,
  onAdd,
  onRemove,
  t,
}: {
  group: ProviderGroup;
  defaultKey: string | null;
  canManage: boolean;
  onToggle: (m: ModelItem) => void;
  onDefault: (m: ModelItem) => void;
  onAdd: () => void;
  onRemove: (m: ModelItem) => void;
  t: TFunction<"models">;
}) {
  const enabledCount = useMemo(() => group.models.filter((m) => m.enabled).length, [group.models]);

  return (
    <Card
      title={group.label}
      actions={
        group.configured ? (
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">
              {t("provider.enabledCount", { count: enabledCount })}
            </span>
            {canManage && (
              <Button variant="secondary" onClick={onAdd}>
                <MdAdd className="size-4" />
                {t("actions.add")}
              </Button>
            )}
          </div>
        ) : (
          <Badge tone="slate">{t("provider.notConfigured")}</Badge>
        )
      }
    >
      {!group.configured ? (
        <p className="text-sm text-muted-foreground">
          {t("provider.notConfiguredHelp", { env: `LLM_${group.provider.toUpperCase()}_API_KEY` })}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {group.models.map((m) => {
            const key = `${m.provider}:${m.model_id}`;
            const isDefault = key === defaultKey;
            return (
              <li key={key} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{m.label}</span>
                    {isDefault && <Badge tone="teal">{t("badges.default")}</Badge>}
                    {m.free && <Badge tone="teal">{t("badges.free")}</Badge>}
                    {m.custom && <Badge tone="slate">{t("badges.custom")}</Badge>}
                  </div>
                  <div className="font-mono text-xs text-muted-foreground">{m.model_id}</div>
                </div>

                {/* Définir par défaut (modèles activés uniquement) */}
                {canManage && m.enabled && (
                  <IconButton
                    label={isDefault ? t("badges.default") : t("actions.makeDefault")}
                    variant="ghost"
                    icon={isDefault ? <MdStar className="text-brand" /> : <MdStarOutline />}
                    onClick={() => !isDefault && onDefault(m)}
                  />
                )}

                {/* Retrait d'un modèle custom */}
                {canManage && m.custom && (
                  <IconButton
                    label={t("actions.remove")}
                    variant="danger"
                    icon={<MdDeleteOutline />}
                    onClick={() => onRemove(m)}
                  />
                )}

                <Switch
                  checked={m.enabled}
                  onCheckedChange={() => onToggle(m)}
                  disabled={!canManage}
                  ariaLabel={t(m.enabled ? "actions.disable" : "actions.enable", { name: m.label })}
                />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
