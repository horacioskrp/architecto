import * as LabelPrimitive from "@radix-ui/react-label";
import * as SeparatorPrimitive from "@radix-ui/react-separator";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

import { Tooltip } from "@/components/radix/Tooltip";
import { cn } from "@/lib/cn";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "default" | "sm" | "icon";

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-foreground shadow hover:bg-primary/90 [&_svg]:text-brand",
  secondary:
    "border border-input bg-background text-foreground shadow-sm hover:bg-accent hover:text-accent-foreground",
  ghost: "text-foreground hover:bg-accent hover:text-accent-foreground",
  danger:
    "border border-destructive/30 bg-background text-destructive shadow-sm hover:bg-destructive hover:text-destructive-foreground",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  default: "h-9 px-4 py-2",
  sm: "h-8 rounded-md px-3 text-xs",
  icon: "size-9",
};

export function Button({
  className,
  variant = "primary",
  size = "default",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button className={cn(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className)} {...props} />
  );
}

/**
 * Action « icône seule » pour les colonnes d'actions : infobulle au survol/focus
 * + libellé accessible (`aria-label`). Réutilise les styles du Button.
 */
export function IconButton({
  label,
  icon,
  onClick,
  variant = "secondary",
  className,
  disabled,
  type = "button",
  side = "top",
}: {
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  className?: string;
  disabled?: boolean;
  type?: "button" | "submit";
  side?: "top" | "right" | "bottom" | "left";
}) {
  return (
    <Tooltip label={label} side={side}>
      <button
        type={type}
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className={cn(BUTTON_BASE, BUTTON_VARIANTS[variant], "size-8", className)}
      >
        {icon}
      </button>
    </Tooltip>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "flex min-h-[72px] w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <LabelPrimitive.Root
        htmlFor={htmlFor}
        className="text-sm font-medium leading-none text-foreground peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
      >
        {label}
      </LabelPrimitive.Root>
      {children}
    </div>
  );
}

export function Card({ title, actions, children }: { title?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-card text-card-foreground">
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          {title && <h2 className="text-sm font-semibold">{title}</h2>}
          {actions}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export type BadgeTone = "slate" | "teal" | "red" | "blue" | "amber" | "violet";

/**
 * Lozenge de statut façon Jira : pastille compacte en MAJUSCULES, fond teinté
 * sémantique. Lisible en thème clair comme sombre.
 */
export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: BadgeTone }) {
  const styles: Record<BadgeTone, string> = {
    slate: "bg-secondary text-secondary-foreground",
    teal: "bg-success/15 text-success",
    red: "bg-destructive/15 text-destructive",
    blue: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
    amber: "bg-amber-500/20 text-amber-700 dark:text-amber-300",
    violet: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[3px] px-1.5 py-0.5 text-[11px] font-bold uppercase leading-none tracking-wide",
        styles[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Separator({ className }: { className?: string }) {
  return (
    <SeparatorPrimitive.Root
      className={cn("my-4 h-px w-full shrink-0 bg-border", className)}
      decorative
      orientation="horizontal"
    />
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="mt-2 text-xs font-medium text-destructive">{message}</p>;
}
