import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MdVisibility } from "react-icons/md";

import { ApiError, listRoles } from "@/api/client";
import type { Role, RolesCatalog } from "@/api/types";
import { Drawer } from "@/components/radix/Drawer";
import { DataTable, type Column } from "@/components/DataTable";
import { ErrorText, IconButton, PageHeader } from "@/components/ui";
import { cn } from "@/lib/cn";

/** Une permission du catalogue + les rôles (du realm) qui la portent. */
type Row = {
  key: string;
  label: string;
  resource: string;
  resourceLabel: string;
  roles: Role[];
};

/**
 * Explorateur **lecture seule** du catalogue de permissions (figé dans le code
 * backend `roles_catalog.py`). Permet de parcourir, par realm et par ressource,
 * chaque permission `ressource:action` et de voir quels rôles la portent.
 * La création/édition de permissions n'existe pas : elles définissent ce que le
 * code applique. On édite leur attribution via les rôles (page Rôles).
 */
export function PermissionsPage() {
  const { t } = useTranslation("permissions");
  const [data, setData] = useState<RolesCatalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeRealm, setActiveRealm] = useState<string>("");
  const [show, setShow] = useState<Row | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await listRoles();
      setData(res);
      setActiveRealm((cur) => cur || res.resources[0]?.realm || res.realms[0]?.realm || "");
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : t("loadError"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Realms présents dans le catalogue (ordre des rôles, pour des onglets cohérents).
  const realms = useMemo(
    () =>
      (data?.realms ?? []).map((r) => ({
        realm: r.realm,
        label: r.label,
        count: (data?.resources ?? [])
          .filter((res) => res.realm === r.realm)
          .reduce((n, res) => n + res.actions.length, 0),
      })),
    [data],
  );

  // Lignes (permissions) du realm actif, avec les rôles qui les portent.
  const rows: Row[] = useMemo(() => {
    if (!data) return [];
    const resources = data.resources.filter((r) => r.realm === activeRealm);
    const realmRoles = data.realms.find((r) => r.realm === activeRealm)?.roles ?? [];
    return resources.flatMap((res) =>
      res.actions.map((a) => ({
        key: a.key,
        label: a.label,
        resource: res.key,
        resourceLabel: res.label,
        roles: realmRoles.filter((role) => role.permissions.some((p) => p.key === a.key)),
      })),
    );
  }, [data, activeRealm]);

  const columns: Column<Row>[] = useMemo(
    () => [
      {
        key: "key",
        header: t("columns.permission"),
        render: (r) => (
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-xs font-medium text-foreground">{r.key}</span>
            <span className="text-xs text-muted-foreground">{r.label}</span>
          </div>
        ),
      },
      {
        key: "resource",
        header: t("columns.resource"),
        render: (r) => (
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            {r.resourceLabel}
          </span>
        ),
      },
      {
        key: "roles",
        header: t("columns.roles"),
        render: (r) => (
          <span className="inline-flex min-w-[1.75rem] items-center justify-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
            {r.roles.length}
          </span>
        ),
      },
    ],
    [t],
  );

  const rowActions = (row: Row) => (
    <div className="flex items-center justify-end">
      <IconButton
        label={t("actions.show")}
        variant="ghost"
        icon={<MdVisibility />}
        onClick={() => setShow(row)}
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <ErrorText message={loadError} />

      {data && (
        <>
          {/* Onglets par realm */}
          <div className="flex gap-1 border-b" role="tablist">
            {realms.map((g) => {
              const active = g.realm === activeRealm;
              return (
                <button
                  key={g.realm}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveRealm(g.realm)}
                  className={cn(
                    "-mb-px border-b-2 px-3 pb-2.5 pt-1 text-sm transition-colors",
                    active
                      ? "border-brand font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {g.label}
                  <span className="ml-1.5 tabular-nums text-muted-foreground">{g.count}</span>
                </button>
              );
            })}
          </div>

          <DataTable<Row>
            columns={columns}
            rows={rows}
            getRowId={(r) => r.key}
            searchText={(r) => `${r.key} ${r.label} ${r.resourceLabel}`}
            searchPlaceholder={t("table.searchPlaceholder")}
            emptyLabel={t("table.empty")}
            actions={rowActions}
          />
        </>
      )}

      {/* Détail d'une permission : rôles qui la portent */}
      <Drawer
        open={show !== null}
        onOpenChange={(o) => !o && setShow(null)}
        title={show ? show.key : ""}
        description={show ? show.resourceLabel : ""}
        footer={
          <button
            type="button"
            onClick={() => setShow(null)}
            className="rounded-md border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {t("actions.close", { ns: "common" })}
          </button>
        }
      >
        {show && (
          <div className="space-y-5 text-sm">
            <div>
              <div className="mb-1 text-sm font-medium text-foreground">{t("drawer.label")}</div>
              <p className="text-muted-foreground">{show.label}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border bg-muted/40 p-3">
                <div className="text-xs text-muted-foreground">{t("drawer.resource")}</div>
                <div className="mt-0.5 text-sm font-medium text-foreground">{show.resourceLabel}</div>
              </div>
              <div className="rounded-lg border bg-muted/40 p-3">
                <div className="text-xs text-muted-foreground">{t("drawer.action")}</div>
                <div className="mt-0.5 font-mono text-sm font-medium text-foreground">
                  {show.key.split(":")[1] ?? show.key}
                </div>
              </div>
            </div>
            <div>
              <div className="mb-2 text-sm font-medium text-foreground">
                {t("drawer.rolesCarrying", { count: show.roles.length })}
              </div>
              {show.roles.length > 0 ? (
                <ul className="divide-y rounded-lg border">
                  {show.roles.map((role) => (
                    <li
                      key={role.name}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <span className="font-mono text-xs text-foreground">{role.name}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {role.source === "keycloak" ? t("drawer.sourceCustom") : t("drawer.sourceBuiltin")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("drawer.noRole")}</p>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
