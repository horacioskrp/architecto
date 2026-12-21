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
    <section className="rounded-xl border bg-card text-card-foreground shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
        <h2 className="text-sm font-semibold">
          {title} <span className="ml-1 font-normal text-muted-foreground">({total})</span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {searchText && (
            <div className="relative">
              <MdSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={searchPlaceholder}
                className="h-9 w-48 rounded-md border border-input bg-transparent py-1.5 pl-8 pr-3 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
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

          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {total === 0 ? "0" : `${start + 1}–${Math.min(start + perPage, total)}`} / {total}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={current === 0}
              aria-label="Page précédente"
              className="grid size-8 place-items-center rounded-md border border-input bg-transparent text-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MdChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={current >= pageCount - 1}
              aria-label="Page suivante"
              className="grid size-8 place-items-center rounded-md border border-input bg-transparent text-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MdChevronRight className="size-4" />
            </button>
          </div>

          {headerAction}
        </div>
      </header>

      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn("h-11 px-5 align-middle font-medium", c.align === "right" && "text-right")}
                >
                  {c.header}
                </th>
              ))}
              {actions && <th className="h-11 px-5 text-right align-middle font-medium">{actionsHeader}</th>}
            </tr>
          </thead>
          <tbody>
            {error ? (
              <tr>
                <td colSpan={colCount} className="px-5 py-12 text-center text-sm text-destructive">
                  {error}
                </td>
              </tr>
            ) : slice.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-5 py-12 text-center text-sm text-muted-foreground">
                  {query.trim() ? "Aucun résultat pour ce filtre." : emptyLabel}
                </td>
              </tr>
            ) : (
              slice.map((row) => (
                <tr key={getRowId(row)} className="border-b transition-colors last:border-0 hover:bg-muted/50">
                  {columns.map((c) => (
                    <td key={c.key} className={cn("px-5 py-3 align-middle", c.align === "right" && "text-right", c.className)}>
                      {c.render(row)}
                    </td>
                  ))}
                  {actions && <td className="px-5 py-3 text-right align-middle">{actions(row)}</td>}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
