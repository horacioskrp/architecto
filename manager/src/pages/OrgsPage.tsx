import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  MdAdd,
  MdCheck,
  MdClose,
  MdDeleteOutline,
  MdEdit,
  MdMoreVert,
  MdPersonAddAlt,
  MdSearch,
  MdShuffle,
  MdToggleOff,
  MdToggleOn,
  MdTune,
} from "react-icons/md";

import {
  ApiError,
  createOrg,
  deleteOrg,
  grantAccess,
  listGrants,
  listOrgs,
  listUsers,
  revokeGrant,
  updateOrg,
} from "@/api/client";
import type { Grant, Org, User } from "@/api/types";
import { usePermissions } from "@/auth/permissions";
import { Column, DataTable } from "@/components/DataTable";
import { ConfirmDialog } from "@/components/radix/AlertDialog";
import {
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/radix/DropdownMenu";
import { Drawer } from "@/components/radix/Drawer";
import { Select } from "@/components/radix/Select";
import { useToast } from "@/components/radix/Toast";
import { Badge, Button, ErrorText, Field, IconButton, Input, PageHeader } from "@/components/ui";
import { cn } from "@/lib/cn";
import { slugify } from "@/lib/slug";

// Valeurs de rôles proposées (le backend accepte toute chaîne ; libellés traduits).
const ROLE_VALUES = ["member", "project-owner", "manager", "auditor"] as const;
const ROLE_LABEL_KEYS: Record<string, string> = {
  member: "roleOptions.member",
  "project-owner": "roleOptions.projectOwner",
  manager: "roleOptions.manager",
  auditor: "roleOptions.auditor",
};
const ROLE_DESC_KEYS: Record<string, string> = {
  member: "roleDescriptions.member",
  "project-owner": "roleDescriptions.projectOwner",
  manager: "roleDescriptions.manager",
  auditor: "roleDescriptions.auditor",
};

// Palette d'identité des teams (alignée sur le backend). Repli aléatoire côté UI.
const TEAM_COLORS = [
  "#6366f1",
  "#06b6d4",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#ef4444",
  "#14b8a6",
  "#3b82f6",
  "#a855f7",
] as const;

/** Couleur aléatoire de la palette (valeur par défaut quand aucune n'est choisie). */
function randomTeamColor(): string {
  return TEAM_COLORS[Math.floor(Math.random() * TEAM_COLORS.length)];
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** HSV (h 0–360, s/v 0–1) → hex `#RRGGBB`. */
function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] =
    hp < 1
      ? [c, x, 0]
      : hp < 2
        ? [x, c, 0]
        : hp < 3
          ? [0, c, x]
          : hp < 4
            ? [0, x, c]
            : hp < 5
              ? [x, 0, c]
              : [c, 0, x];
  const m = v - c;
  const to = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** hex `#RRGGBB` → chaîne `rgb(r, g, b)` (vide si invalide). */
function hexToRgbString(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "";
  const int = parseInt(m[1], 16);
  return `rgb(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255})`;
}

/** hex `#RRGGBB` → HSV, ou `null` si invalide. */
function hexToHsv(hex: string): { h: number; s: number; v: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const int = parseInt(m[1], 16);
  const r = ((int >> 16) & 255) / 255;
  const g = ((int >> 8) & 255) / 255;
  const b = (int & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = (((g - b) / d) % 6 + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/**
 * Champ « Couleur » : sélecteur de dégradé inline (zone saturation/luminosité +
 * curseur de teinte), toujours visible — pas de clic pour l'ouvrir. Puis les
 * couleurs proposées, et un bouton aléatoire pleine largeur en bas.
 */
function ColorField({
  id,
  value,
  onChange,
  label,
  randomLabel,
}: {
  id: string;
  value: string;
  onChange: (hex: string) => void;
  label: string;
  randomLabel: string;
}) {
  const [hsv, setHsv] = useState(() => hexToHsv(value) ?? { h: 0, s: 1, v: 1 });
  const svRef = useRef<HTMLDivElement>(null);

  // Resync depuis `value` quand il change de l'extérieur (palette, aléatoire, édition).
  useEffect(() => {
    if (hsvToHex(hsv.h, hsv.s, hsv.v).toLowerCase() !== value.toLowerCase()) {
      setHsv(hexToHsv(value) ?? { h: 0, s: 1, v: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const update = (next: { h: number; s: number; v: number }) => {
    setHsv(next);
    onChange(hsvToHex(next.h, next.s, next.v));
  };

  const pickSV = (clientX: number, clientY: number) => {
    const el = svRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    update({
      ...hsv,
      s: clamp01((clientX - r.left) / r.width),
      v: 1 - clamp01((clientY - r.top) / r.height),
    });
  };

  return (
    <Field label={label} htmlFor={id}>
      <div className="space-y-3">
        {/* Dégradé saturation (→) / luminosité (↑) pour la teinte courante */}
        <div
          ref={svRef}
          role="slider"
          aria-label={label}
          aria-valuetext={value}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pickSV(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) pickSV(e.clientX, e.clientY);
          }}
          className="relative h-32 w-full cursor-crosshair rounded-md border border-border"
          style={{
            backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
            backgroundImage:
              "linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, rgba(255,255,255,0))",
          }}
        >
          <span
            className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/40"
            style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: value }}
          />
        </div>
        {/* Curseur de teinte (arc-en-ciel) */}
        <input
          id={id}
          type="range"
          min={0}
          max={360}
          step={1}
          value={Math.round(hsv.h)}
          onChange={(e) => update({ ...hsv, h: Number(e.target.value) })}
          aria-label={`${label} — teinte`}
          className="h-3 w-full cursor-pointer appearance-none rounded-full border border-border"
          style={{
            backgroundImage:
              "linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)",
          }}
        />
        {/* Valeurs de la couleur sélectionnée (hex + RVB) */}
        <div className="flex items-center gap-2.5 rounded-md border border-border bg-muted/40 px-2.5 py-1.5">
          <span
            className="size-6 shrink-0 rounded-full ring-1 ring-border"
            style={{ backgroundColor: value }}
          />
          <span className="font-mono text-sm font-medium uppercase text-foreground">{value}</span>
          <span className="ml-auto font-mono text-xs text-muted-foreground">
            {hexToRgbString(value)}
          </span>
        </div>
        {/* Couleurs proposées */}
        <div className="flex flex-wrap gap-2">
          {TEAM_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onChange(c)}
              aria-label={c}
              className={cn(
                "size-7 rounded-full border-2 transition-transform hover:scale-110",
                value.toLowerCase() === c.toLowerCase() ? "border-foreground" : "border-transparent",
              )}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        {/* Aléatoire : bouton pleine largeur en bas */}
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          onClick={() => onChange(randomTeamColor())}
        >
          <MdShuffle className="size-4" />
          {randomLabel}
        </Button>
      </div>
    </Field>
  );
}

/** Initiales (1–2 lettres) pour la pastille d'avatar d'un utilisateur. */
function initials(label: string): string {
  const parts = label.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function OrgsPage() {
  const { t } = useTranslation("orgs");
  const { notify } = useToast();
  const { can } = usePermissions();
  const ROLE_OPTIONS = useMemo(
    () => ROLE_VALUES.map((value) => ({ value, label: t(ROLE_LABEL_KEYS[value]) })),
    [t],
  );
  const canCreate = can("teams:create");
  const canUpdate = can("teams:update");
  const canDelete = can("teams:delete");
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [usersById, setUsersById] = useState<Map<string, User>>(new Map());
  const [directoryUsers, setDirectoryUsers] = useState<User[]>([]);
  const [membersByOrg, setMembersByOrg] = useState<Record<string, Grant[]>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  // Tiroir de création
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState<string>(randomTeamColor());
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const slug = useMemo(() => slugify(name), [name]);

  // Tiroir d'édition
  const [editing, setEditing] = useState<Org | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editColor, setEditColor] = useState<string>(randomTeamColor());
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Tiroir de gestion des membres
  const [managed, setManaged] = useState<Org | null>(null);
  const [attachSub, setAttachSub] = useState(""); // repli manuel (annuaire indisponible)
  const [attachRole, setAttachRole] = useState("member");
  const [attaching, setAttaching] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState(""); // recherche dans l'annuaire
  const [selectedSubs, setSelectedSubs] = useState<Set<string>>(new Set()); // ajout multiple

  // Suppression
  const [toDelete, setToDelete] = useState<Org | null>(null);

  const userLabel = useCallback(
    (sub: string) => usersById.get(sub)?.username ?? sub,
    [usersById],
  );

  const loadMembers = useCallback(async (slugs: string[]) => {
    const entries = await Promise.all(
      slugs.map(async (s) => [s, await listGrants(s).catch(() => [])] as const),
    );
    setMembersByOrg(Object.fromEntries(entries));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const loaded = await listOrgs();
      setOrgs(loaded);
      setLoadError(null);
      await loadMembers(loaded.map((o) => o.slug));
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : t("errors.load"));
    }
    // Annuaire Keycloak : optionnel (indisponible en dev sans Keycloak).
    try {
      const users = await listUsers();
      setDirectoryUsers(users);
      setUsersById(new Map(users.map((u) => [u.id, u])));
    } catch {
      setDirectoryUsers([]);
    }
  }, [loadMembers, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // --- création ---------------------------------------------------------------

  function openCreate(): void {
    setName("");
    setDescription("");
    setColor(randomTeamColor()); // couleur aléatoire par défaut (modifiable)
    setCreateError(null);
    setCreateOpen(true);
  }

  async function submitCreate(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!name.trim() || !slug) return;
    setCreating(true);
    setCreateError(null);
    try {
      await createOrg(slug, name.trim(), description.trim() || null, color);
      notify(t("toast.created", { name: name.trim() }));
      setCreateOpen(false);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("errors.create");
      setCreateError(msg);
      notify(msg, "error");
    } finally {
      setCreating(false);
    }
  }

  // --- édition ----------------------------------------------------------------

  function openEdit(org: Org): void {
    setEditing(org);
    setEditName(org.name);
    setEditDesc(org.description ?? "");
    setEditColor(org.color ?? randomTeamColor());
    setEditError(null);
  }

  async function submitEdit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!editing || !editName.trim()) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateOrg(editing.slug, {
        name: editName.trim(),
        description: editDesc.trim() || null,
        color: editColor,
      });
      notify(t("toast.updated"));
      setEditing(null);
      await refresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("errors.update");
      setEditError(msg);
      notify(msg, "error");
    } finally {
      setSavingEdit(false);
    }
  }

  // --- activation / suppression -----------------------------------------------

  const setEnabled = useCallback(
    async (org: Org, enabled: boolean) => {
      try {
        await updateOrg(org.slug, { enabled });
        notify(enabled ? t("toast.enabled", { name: org.name }) : t("toast.disabled", { name: org.name }));
        await refresh();
      } catch (err) {
        notify(err instanceof ApiError ? err.message : t("errors.action"), "error");
      }
    },
    [notify, refresh, t],
  );

  async function confirmDelete(): Promise<void> {
    if (!toDelete) return;
    const slugToDelete = toDelete.slug;
    try {
      await deleteOrg(slugToDelete);
      notify(t("toast.deleted", { name: toDelete.name }));
      setToDelete(null);
      await refresh();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : t("errors.delete"), "error");
    }
  }

  // --- gestion des membres ----------------------------------------------------

  const openManage = useCallback((org: Org) => {
    setManaged(org);
    setAttachSub("");
    setAttachRole("member");
    setManageError(null);
    setUserQuery("");
    setSelectedSubs(new Set());
  }, []);

  const members = managed ? (membersByOrg[managed.slug] ?? []) : [];
  const memberSubs = useMemo(() => new Set(members.map((g) => g.subject_sub)), [members]);
  const attachableUsers = useMemo(
    () => directoryUsers.filter((u) => !memberSubs.has(u.id)),
    [directoryUsers, memberSubs],
  );
  const filteredAttachable = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return attachableUsers;
    return attachableUsers.filter(
      (u) => u.username.toLowerCase().includes(q) || (u.email?.toLowerCase().includes(q) ?? false),
    );
  }, [attachableUsers, userQuery]);

  function toggleSub(sub: string): void {
    setSelectedSubs((cur) => {
      const next = new Set(cur);
      if (next.has(sub)) next.delete(sub);
      else next.add(sub);
      return next;
    });
  }

  async function reloadManagedMembers(): Promise<void> {
    if (!managed) return;
    const grants = await listGrants(managed.slug).catch(() => []);
    setMembersByOrg((cur) => ({ ...cur, [managed.slug]: grants }));
  }

  // Repli manuel (sub Keycloak saisi à la main) quand l'annuaire est indisponible.
  async function attachManual(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!managed || !attachSub.trim()) return;
    setAttaching(true);
    setManageError(null);
    try {
      await grantAccess(managed.slug, attachSub.trim(), attachRole);
      notify(t("toast.attachedCount", { count: 1 }));
      setAttachSub("");
      await reloadManagedMembers();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t("errors.attach");
      setManageError(msg);
      notify(msg, "error");
    } finally {
      setAttaching(false);
    }
  }

  // Ajout multiple : rattache tous les utilisateurs sélectionnés avec le même rôle.
  async function attachSelected(): Promise<void> {
    if (!managed || selectedSubs.size === 0) return;
    setAttaching(true);
    setManageError(null);
    const subs = [...selectedSubs];
    const results = await Promise.allSettled(
      subs.map((sub) => grantAccess(managed.slug, sub, attachRole)),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.length - ok;
    await reloadManagedMembers();
    setSelectedSubs(new Set());
    setUserQuery("");
    setAttaching(false);
    if (failed === 0) {
      notify(t("toast.attachedCount", { count: ok }));
    } else if (ok === 0) {
      const msg = t("errors.attach");
      setManageError(msg);
      notify(msg, "error");
    } else {
      notify(t("toast.attachedPartial", { ok, failed }), "error");
    }
  }

  async function changeRole(grant: Grant, role: string): Promise<void> {
    if (!managed || role === grant.role) return;
    try {
      await grantAccess(managed.slug, grant.subject_sub, role);
      notify(t("toast.roleUpdated"));
      await reloadManagedMembers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : t("errors.action"), "error");
    }
  }

  async function detach(grant: Grant): Promise<void> {
    try {
      await revokeGrant(grant.id);
      notify(t("toast.detached"));
      await reloadManagedMembers();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : t("errors.detach"), "error");
    }
  }

  const columns: Column<Org>[] = useMemo(
    () => [
      {
        key: "name",
        header: t("columns.name"),
        render: (o) => (
          <div className="flex items-center gap-3">
            <span
              className="size-9 shrink-0 rounded-full ring-1 ring-border"
              style={{ backgroundColor: o.color ?? "hsl(var(--muted-foreground))" }}
              title={o.color ?? undefined}
            />
            <div className="min-w-0">
              <div className="truncate font-medium text-foreground">{o.name}</div>
              <div className="font-mono text-[11px] text-muted-foreground">{o.slug}</div>
            </div>
          </div>
        ),
      },
      {
        key: "status",
        header: t("columns.status"),
        render: (o) =>
          o.enabled ? <Badge tone="teal">{t("status.enabled")}</Badge> : <Badge tone="red">{t("status.disabled")}</Badge>,
      },
      {
        key: "description",
        header: t("columns.description"),
        render: (o) => <span className="text-muted-foreground">{o.description || "—"}</span>,
      },
      {
        key: "members",
        header: t("columns.members"),
        render: (o) => {
          const grants = membersByOrg[o.slug] ?? [];
          if (grants.length === 0) return <span className="text-muted-foreground">—</span>;
          const MAX_AVATARS = 3;
          const shown = grants.slice(0, MAX_AVATARS);
          const extra = grants.length - shown.length;
          const allNames = grants.map((g) => userLabel(g.subject_sub)).join(", ");
          return (
            <div className="flex items-center gap-2" title={allNames}>
              <div className="flex items-center">
                {shown.map((g, i) => {
                  const label = userLabel(g.subject_sub);
                  return (
                    <span
                      key={g.id}
                      title={label}
                      className="grid size-7 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground ring-2 ring-background"
                      style={{ marginLeft: i === 0 ? 0 : "-0.5rem", zIndex: shown.length - i }}
                    >
                      {initials(label)}
                    </span>
                  );
                })}
                {extra > 0 && (
                  <span
                    className="grid size-7 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground ring-2 ring-background"
                    style={{ marginLeft: "-0.5rem" }}
                  >
                    +{extra}
                  </span>
                )}
              </div>
              <Badge tone="teal">{grants.length}</Badge>
            </div>
          );
        },
      },
    ],
    [membersByOrg, userLabel, t],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          canCreate ? (
            <Button onClick={openCreate}>
              <MdAdd className="size-4" />
              {t("create.button")}
            </Button>
          ) : undefined
        }
      />

      <DataTable
        title={t("title")}
        columns={columns}
        rows={orgs}
        getRowId={(o) => o.id}
        searchText={(o) => `${o.slug} ${o.name} ${o.description ?? ""}`}
        emptyLabel={t("table.empty")}
        error={loadError}
        onRowClick={openManage}
        actions={(o) => (
          <div className="flex items-center justify-end gap-1">
            <IconButton label={t("actions.manage")} variant="secondary" icon={<MdTune />} onClick={() => openManage(o)} />
            {(canUpdate || canDelete) && (
              <DropdownMenu>
                <DropdownTrigger
                  aria-label={t("actions.rowActions", { name: o.name })}
                  className="grid size-8 place-items-center rounded-md border border-input bg-background text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <MdMoreVert className="size-5" />
                </DropdownTrigger>
                <DropdownContent>
                  {canUpdate && (
                    <DropdownItem onSelect={() => openEdit(o)}>
                      <MdEdit className="size-4" />
                      {t("actions.edit")}
                    </DropdownItem>
                  )}
                  {canUpdate && <DropdownSeparator />}
                  {canUpdate && o.enabled && (
                    <DropdownItem onSelect={() => void setEnabled(o, false)}>
                      <MdToggleOff className="size-4" />
                      {t("actions.disable")}
                    </DropdownItem>
                  )}
                  {canUpdate && !o.enabled && (
                    <DropdownItem onSelect={() => void setEnabled(o, true)}>
                      <MdToggleOn className="size-4" />
                      {t("actions.enable")}
                    </DropdownItem>
                  )}
                  {canDelete && !o.enabled && (
                    <DropdownItem tone="danger" onSelect={() => setToDelete(o)}>
                      <MdDeleteOutline className="size-4" />
                      {t("actions.delete")}
                    </DropdownItem>
                  )}
                </DropdownContent>
              </DropdownMenu>
            )}
          </div>
        )}
      />

      {/* Création */}
      <Drawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t("create.title")}
        description={t("create.subtitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="team-create-form" disabled={creating || !slug}>
              {creating ? t("create.submitting") : t("create.submit")}
            </Button>
          </>
        }
      >
        <form id="team-create-form" onSubmit={submitCreate} className="space-y-4">
          <Field label={t("fields.name")} htmlFor="org-name">
            <Input
              id="org-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("create.namePlaceholder")}
              autoFocus
            />
          </Field>
          <Field label={t("fields.description")} htmlFor="org-desc">
            <textarea
              id="org-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("create.descPlaceholder")}
              rows={3}
              className="w-full resize-y rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-ring focus:ring-1 focus:ring-ring"
            />
          </Field>
          <ColorField
            id="org-color"
            value={color}
            onChange={setColor}
            label={t("fields.color")}
            randomLabel={t("actions.random")}
          />
          <div className="rounded border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
            {t("create.slugGenerated")} <span className="font-mono text-foreground">{slug || "—"}</span>
          </div>
          <ErrorText message={createError} />
        </form>
      </Drawer>

      {/* Édition */}
      <Drawer
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
        title={editing ? t("edit.title", { name: editing.name }) : ""}
        description={editing ? editing.slug : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t("actions.cancel", { ns: "common" })}
            </Button>
            <Button type="submit" form="team-edit-form" disabled={savingEdit || !editName.trim()}>
              {savingEdit ? t("actions.saving", { ns: "common" }) : t("actions.save", { ns: "common" })}
            </Button>
          </>
        }
      >
        <form id="team-edit-form" onSubmit={submitEdit} className="space-y-4">
          <Field label={t("fields.name")} htmlFor="edit-name">
            <Input id="edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
          </Field>
          <Field label={t("fields.description")} htmlFor="edit-desc">
            <textarea
              id="edit-desc"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              rows={3}
              className="w-full resize-y rounded border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-ring focus:ring-1 focus:ring-ring"
            />
          </Field>
          <ColorField
            id="edit-color"
            value={editColor}
            onChange={setEditColor}
            label={t("fields.color")}
            randomLabel={t("actions.random")}
          />
          <ErrorText message={editError} />
        </form>
      </Drawer>

      {/* Gestion des membres */}
      <Drawer
        open={managed !== null}
        onOpenChange={(o) => {
          if (!o) setManaged(null);
        }}
        title={managed ? t("manage.title", { name: managed.name }) : ""}
        description={managed ? managed.slug : undefined}
      >
        {managed && (
          <div className="space-y-5">
            {/* Ajouter des membres (carte en haut) */}
            <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <MdPersonAddAlt className="size-4" />
                {t("manage.attachHeading")}
              </p>

              {directoryUsers.length > 0 ? (
                attachableUsers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("manage.allAttached")}</p>
                ) : (
                  <>
                    {/* Recherche dans l'annuaire */}
                    <div className="relative">
                      <MdSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={userQuery}
                        onChange={(e) => setUserQuery(e.target.value)}
                        placeholder={t("manage.searchUser")}
                        className="pl-8"
                      />
                    </div>

                    {/* Liste d'utilisateurs rattachables (cases à cocher) */}
                    <ul className="scroll-thin max-h-48 divide-y divide-border/60 overflow-y-auto rounded-md border border-border bg-background">
                      {filteredAttachable.length === 0 ? (
                        <li className="px-3 py-3 text-xs text-muted-foreground">{t("manage.noMatch")}</li>
                      ) : (
                        filteredAttachable.map((u) => {
                          const checked = selectedSubs.has(u.id);
                          return (
                            <li key={u.id}>
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                onClick={() => toggleSub(u.id)}
                                className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent"
                              >
                                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
                                  {initials(u.username)}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm text-foreground">{u.username}</span>
                                  {u.email && (
                                    <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                                  )}
                                </span>
                                <span
                                  className={cn(
                                    "grid size-5 shrink-0 place-items-center rounded border transition-colors",
                                    checked ? "border-primary bg-primary text-primary-foreground" : "border-input",
                                  )}
                                >
                                  {checked && <MdCheck className="size-3.5" />}
                                </span>
                              </button>
                            </li>
                          );
                        })
                      )}
                    </ul>

                    {/* Rôle appliqué + bouton d'ajout */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <Select
                          ariaLabel={t("manage.roleAria")}
                          value={attachRole}
                          onValueChange={setAttachRole}
                          options={ROLE_OPTIONS}
                          className="min-w-0 w-44"
                        />
                        <Button
                          type="button"
                          onClick={() => void attachSelected()}
                          disabled={attaching || selectedSubs.size === 0}
                          className="ml-auto"
                        >
                          {attaching
                            ? t("manage.attaching")
                            : selectedSubs.size === 0
                              ? t("manage.attachDefault")
                              : t("manage.attachCount", { count: selectedSubs.size })}
                        </Button>
                      </div>
                      {ROLE_DESC_KEYS[attachRole] && (
                        <p className="text-xs text-muted-foreground">{t(ROLE_DESC_KEYS[attachRole])}</p>
                      )}
                    </div>
                  </>
                )
              ) : (
                /* Repli : annuaire indisponible → saisie manuelle du sub */
                <form onSubmit={attachManual} className="space-y-2">
                  <Input
                    value={attachSub}
                    onChange={(e) => setAttachSub(e.target.value)}
                    placeholder={t("manage.subPlaceholder")}
                  />
                  <div className="flex items-center gap-2">
                    <Select
                      ariaLabel={t("manage.roleAria")}
                      value={attachRole}
                      onValueChange={setAttachRole}
                      options={ROLE_OPTIONS}
                      className="min-w-0 w-44"
                    />
                    <Button type="submit" disabled={attaching || !attachSub.trim()} className="ml-auto">
                      {attaching ? t("manage.attaching") : t("manage.attach")}
                    </Button>
                  </div>
                </form>
              )}
              <ErrorText message={manageError} />
            </div>

            {/* Membres rattachés */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("manage.membersHeading", { count: members.length })}
              </h3>

              {members.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("manage.noMember")}</p>
              ) : (
                <ul className="divide-y divide-border/70 rounded border border-border">
                  {members.map((g) => {
                    const u = usersById.get(g.subject_sub);
                    const roleOptions = ROLE_OPTIONS.some((r) => r.value === g.role)
                      ? ROLE_OPTIONS
                      : [...ROLE_OPTIONS, { value: g.role, label: g.role }];
                    return (
                      <li key={g.id} className="flex items-center gap-2 px-3 py-2">
                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
                          {initials(u?.username ?? g.subject_sub)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-foreground">
                            {u?.username ?? g.subject_sub}
                          </div>
                          {u?.email && <div className="truncate text-xs text-muted-foreground">{u.email}</div>}
                        </div>
                        <Select
                          ariaLabel={t("manage.roleOf", { name: u?.username ?? g.subject_sub })}
                          value={g.role}
                          onValueChange={(role) => void changeRole(g, role)}
                          options={roleOptions}
                          className="min-w-0 w-36 shrink-0"
                        />
                        <button
                          type="button"
                          onClick={() => void detach(g)}
                          title={t("manage.detach")}
                          aria-label={t("manage.detachUser", { name: u?.username ?? g.subject_sub })}
                          className="grid size-8 shrink-0 place-items-center rounded text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <MdClose className="size-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
        title={t("delete.title")}
        description={toDelete ? t("delete.description", { name: toDelete.name }) : ""}
        confirmLabel={t("actions.delete", { ns: "common" })}
        destructive
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
