import * as Dialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import { MdClose } from "react-icons/md";
import type { ReactNode } from "react";

/** Panneau latéral (sheet) — style shadcn. */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation("common");
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px] animate-fade-in" />
        <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-[min(28rem,96vw)] flex-col border-l bg-background shadow-lg outline-none animate-slide-in-right">
          <header className="flex items-start justify-between gap-3 border-b px-6 py-4">
            <div className="space-y-1">
              <Dialog.Title className="text-base font-semibold text-foreground">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="text-sm text-muted-foreground">{description}</Dialog.Description>
              )}
            </div>
            <Dialog.Close
              className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
              aria-label={t("actions.close")}
            >
              <MdClose className="size-5" />
            </Dialog.Close>
          </header>
          <div className="scroll-thin flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t px-6 py-4">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
