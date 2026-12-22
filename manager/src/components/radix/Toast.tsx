import * as ToastPrimitive from "@radix-ui/react-toast";
import { MdCheckCircle, MdError } from "react-icons/md";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

type ToastTone = "success" | "error";
type ToastItem = { id: number; title: string; tone: ToastTone };

type ToastApi = { notify: (title: string, tone?: ToastTone) => void };

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast doit être utilisé dans <ToastProvider>");
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const notify = useCallback((title: string, tone: ToastTone = "success") => {
    setItems((cur) => [...cur, { id: Date.now() + Math.random(), title, tone }]);
  }, []);

  const api = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={api}>
      <ToastPrimitive.Provider swipeDirection="right" duration={4000}>
        {children}
        {items.map((t) => (
          <ToastPrimitive.Root
            key={t.id}
            onOpenChange={(open) => {
              if (!open) setItems((cur) => cur.filter((i) => i.id !== t.id));
            }}
            className="flex items-center gap-3 rounded-lg border bg-popover px-4 py-3 text-popover-foreground shadow-lg animate-toast-in data-[state=closed]:opacity-0"
          >
            {t.tone === "success" ? (
              <MdCheckCircle className="size-5 shrink-0 text-success" />
            ) : (
              <MdError className="size-5 shrink-0 text-destructive" />
            )}
            <ToastPrimitive.Title
              className={cn("text-sm font-medium", t.tone === "error" ? "text-destructive" : "text-foreground")}
            >
              {t.title}
            </ToastPrimitive.Title>
          </ToastPrimitive.Root>
        ))}
        <ToastPrimitive.Viewport className="fixed bottom-0 right-0 z-[60] m-4 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 outline-none" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}
