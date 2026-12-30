import { useTranslation } from "react-i18next";
import { X } from "lucide-react";

import type { ImageAttachment } from "@/lib/images";

/**
 * Vignettes d'images jointes : en attente d'envoi dans le composer (avec bouton
 * de retrait) ou ré-affichées sous un message utilisateur (sans `onRemove`).
 */
export function ImageThumbs({
  images,
  onRemove,
}: {
  images: ImageAttachment[];
  onRemove?: (name: string) => void;
}): JSX.Element | null {
  const { t } = useTranslation("chat");
  if (images.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {images.map((img) => (
        <div
          key={img.name}
          className="group relative size-16 overflow-hidden rounded-lg border border-border bg-muted"
          title={img.name}
        >
          <img src={img.dataUrl} alt={img.name} className="size-full object-cover" />
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(img.name)}
              aria-label={t("image.remove", { name: img.name })}
              className="absolute right-0.5 top-0.5 flex size-5 items-center justify-center rounded-full bg-background/80 text-foreground opacity-0 shadow-sm transition-opacity hover:bg-background group-hover:opacity-100"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
