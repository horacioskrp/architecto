import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MdChevronLeft, MdChevronRight, MdSearch } from "react-icons/md";

import { Select } from "@/components/radix/Select";
import { cn } from "@/lib/cn";

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
  align?: "left" | "right";
};

const PER_PAGE = [10, 25, 50];

export function DataTable<T>({
  title,
  columns,
  rows,
  getRowId,
  searchText,
  searchPlaceholder,
  toolbar,
  headerAction,
  actions,
  actionsHeader,
  onRowClick,
  emptyLabel,
  error,
}: {
  title?: string;
  columns: Column<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  searchText?: (row: T) => string;
  searchPlaceholder?: string;
  /** Contrôles additionnels (filtres…) rendus juste à côté de la recherche. */
  toolbar?: ReactNode;
  headerAction?: ReactNode;
  actions?: (row: T) => ReactNode;
  actionsHeader?: string;
  /** Rend la ligne entière cliquable (ouvre le détail), façon Jira. */
  onRowClick?: (row: T) => void;
  emptyLabel: string;
  error?: string | null;
}) {
  const { t } = useTranslation("common");
  const [query, setQuery] = useState("");
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchText) return rows;
    return rows.filter((r) => searchText(r).toLowerCase().includes(q));
  }, [rows, query, searchText]);

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / perPage));
  const current = Math.min(page, pageCount - 1);
  const start = total === 0 ? 0 : current * perPage;
  const slice = filtered.slice(start, start + perPage);
  const colCount = columns.length + (actions ? 1 : 0);

  return (
    <div className="space-y-4">
      {/* Barre d'outils */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {title && (
            <h2 className="text-sm font-medium text-foreground">
              {title} <span className="text-muted-foreground">({total})</span>
            </h2>
          )}
          {searchText && (
            <div className="relative">
              <MdSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={searchPlaceholder ?? t("table.searchPlaceholder")}
                className="h-9 w-56 rounded-md border border-input bg-transparent py-1.5 pl-8 pr-3 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
          )}
          {toolbar}
        </div>
        {headerAction}
      </div>

      {/* Table */}
      <div className="scroll-thin overflow-x-auto rounded-lg border bg-card">
        <table className="w-full caption-bottom text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    "h-9 whitespace-nowrap px-4 text-left align-middle text-[11px] font-semibold uppercase tracking-wide text-muted-foreground",
                    c.align === "right" && "text-right",
                  )}
                >
                  {c.header}
                </th>
              ))}
              {actions && (
                <th className="h-9 whitespace-nowrap px-4 text-right align-middle text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {actionsHeader ?? t("table.actions")}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {error ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-12 text-center text-sm text-destructive">
                  {error}
                </td>
              </tr>
            ) : slice.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-12 text-center text-sm text-muted-foreground">
                  {query.trim() ? t("table.noFilterResult") : emptyLabel}
                </td>
              </tr>
            ) : (
              slice.map((row) => {
                const clickable = Boolean(onRowClick);
                return (
                  <tr
                    key={getRowId(row)}
                    className={cn(
                      "border-b transition-colors last:border-0 hover:bg-muted/50",
                      clickable &&
                        "cursor-pointer outline-none focus-visible:bg-muted/50 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                    )}
                    {...(clickable
                      ? {
                          role: "button",
                          tabIndex: 0,
                          onClick: () => onRowClick?.(row),
                          onKeyDown: (e: React.KeyboardEvent) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onRowClick?.(row);
                            }
                          },
                        }
                      : {})}
                  >
                    {columns.map((c) => (
                      <td
                        key={c.key}
                        className={cn("px-4 py-2.5 align-middle", c.align === "right" && "text-right", c.className)}
                      >
                        {c.render(row)}
                      </td>
                    ))}
                    {actions && (
                      <td
                        className="px-4 py-1.5 text-right align-middle"
                        onClick={(e) => e.stopPropagation()}
                        role="presentation"
                      >
                        {actions(row)}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {total === 0 ? t("table.noResult") : t("table.result", { count: total })}
        </p>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">{t("table.rowsPerPage")}</span>
            <Select
              ariaLabel={t("table.rowsPerPage")}
              value={String(perPage)}
              onValueChange={(v) => {
                setPerPage(Number(v));
                setPage(0);
              }}
              options={PER_PAGE.map((n) => ({ value: String(n), label: String(n) }))}
              className="h-8 min-w-0 w-16"
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {t("table.pageOf", { current: current + 1, total: pageCount })}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={current === 0}
              aria-label={t("table.previousPage")}
              className="grid size-8 place-items-center rounded-md border border-input bg-transparent text-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MdChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={current >= pageCount - 1}
              aria-label={t("table.nextPage")}
              className="grid size-8 place-items-center rounded-md border border-input bg-transparent text-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MdChevronRight className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
