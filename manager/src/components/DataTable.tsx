import { useMemo, useState, type ReactNode } from "react";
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
  searchPlaceholder = "Filtrer…",
  headerAction,
  actions,
  actionsHeader = "Actions",
  emptyLabel,
  error,
}: {
  title: string;
  columns: Column<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  searchText?: (row: T) => string;
  searchPlaceholder?: string;
  headerAction?: ReactNode;
  actions?: (row: T) => ReactNode;
  actionsHeader?: string;
  emptyLabel: string;
  error?: string | null;
}) {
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
    <section className="rounded border border-line bg-card shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold text-ink">
          {title} <span className="ml-1 font-normal text-muted">({total})</span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {searchText && (
            <div className="relative">
              <MdSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={searchPlaceholder}
                className="w-44 rounded border border-line bg-white py-1.5 pl-8 pr-3 text-sm text-ink outline-none transition-colors placeholder:text-muted/60 focus:border-accent focus:ring-1 focus:ring-accent"
              />
            </div>
          )}

          <Select
            ariaLabel="Lignes par page"
            value={String(perPage)}
            onValueChange={(v) => {
              setPerPage(Number(v));
              setPage(0);
            }}
            options={PER_PAGE.map((n) => ({ value: String(n), label: `${n} / page` }))}
            className="min-w-0 w-28"
          />

          <div className="flex items-center gap-1 text-xs text-muted">
            <span className="tabular-nums">
              {total === 0 ? "0" : `${start + 1}–${Math.min(start + perPage, total)}`} / {total}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={current === 0}
              aria-label="Page précédente"
              className="grid size-7 place-items-center rounded border border-line bg-white text-ink transition-colors hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MdChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={current >= pageCount - 1}
              aria-label="Page suivante"
              className="grid size-7 place-items-center rounded border border-line bg-white text-ink transition-colors hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MdChevronRight className="size-4" />
            </button>
          </div>

          {headerAction}
        </div>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
              {columns.map((c) => (
                <th key={c.key} className={cn("px-5 py-2.5 font-semibold", c.align === "right" && "text-right")}>
                  {c.header}
                </th>
              ))}
              {actions && <th className="px-5 py-2.5 text-right font-semibold">{actionsHeader}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {error ? (
              <tr>
                <td colSpan={colCount} className="px-5 py-10 text-center text-sm text-danger">
                  {error}
                </td>
              </tr>
            ) : slice.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-5 py-10 text-center text-sm text-muted">
                  {query.trim() ? "Aucun résultat pour ce filtre." : emptyLabel}
                </td>
              </tr>
            ) : (
              slice.map((row) => (
                <tr key={getRowId(row)} className="hover:bg-page/60">
                  {columns.map((c) => (
                    <td key={c.key} className={cn("px-5 py-2.5", c.align === "right" && "text-right", c.className)}>
                      {c.render(row)}
                    </td>
                  ))}
                  {actions && <td className="px-5 py-2.5 text-right">{actions(row)}</td>}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
