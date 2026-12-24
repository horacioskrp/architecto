import { DraftingCompass } from "lucide-react";

import { cn } from "@/lib/utils";

/** Pastille logo : carré arrondi argile + glyphe « compas d'architecte ». */
export function LogoMark({ className }: { className?: string }): JSX.Element {
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg bg-clay text-clay-foreground shadow-sm",
        className,
      )}
      aria-hidden="true"
    >
      <DraftingCompass className="size-4" />
    </span>
  );
}

/** Logo + nom de l'app, pour l'en-tête de la barre latérale (identité Manager). */
export function Wordmark(): JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <LogoMark />
      <span className="text-sm font-bold tracking-[0.18em] text-foreground">ARCHITECTO</span>
    </div>
  );
}

/** Pastille d'initiale, pour un avatar utilisateur ou assistant. */
export function Avatar({
  label,
  variant = "muted",
  className,
}: {
  label: string;
  variant?: "muted" | "clay";
  className?: string;
}): JSX.Element {
  const initial = label.trim().charAt(0).toUpperCase() || "?";
  return (
    <span
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
        variant === "clay"
          ? "bg-clay text-clay-foreground"
          : "bg-muted text-muted-foreground",
        className,
      )}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
