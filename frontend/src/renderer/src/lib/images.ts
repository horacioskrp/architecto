// Pièces jointes **image** du chat (distinctes des pièces texte de `attachments.ts`).
// Une image est lue en **data URL base64** et envoyée telle quelle au modèle vision
// via le champ `images` de la requête chat. Plafonds alignés sur le garde-fou backend
// (`features/chat/schemas.py` : ≤ 6 images, data URL ≤ 4 Mo de caractères).

import i18n from "@/i18n";
import { formatBytes } from "@/lib/attachments";

export interface ImageAttachment {
  name: string;
  mime: string;
  size: number; // octets du fichier d'origine
  dataUrl: string; // "data:image/...;base64,..."
}

/** Nombre maximum d'images par message (aligné backend `MAX_IMAGES`). */
export const MAX_IMAGES = 6;
/**
 * Taille max par image (3 Mo) : une fois encodée en base64 (~×1,33) la data URL
 * reste sous le plafond backend de 4 Mo de caractères.
 */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/** Types image acceptés en pièce jointe (sélecteur + validation). */
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export interface ReadImagesResult {
  accepted: ImageAttachment[];
  rejected: { name: string; reason: string }[];
}

/** Lit un fichier en data URL base64 (rejette en cas d'échec de lecture). */
function toDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read error"));
    reader.readAsDataURL(file);
  });
}

/**
 * Lit des images en pièces jointes, en écartant : type non image, trop grosse
 * (> MAX_IMAGE_BYTES), doublon de nom, et au-delà du plafond de nombre (en tenant
 * compte des images `existing` déjà en attente).
 */
export async function readImages(
  files: File[],
  existing: ImageAttachment[],
): Promise<ReadImagesResult> {
  const accepted: ImageAttachment[] = [];
  const rejected: { name: string; reason: string }[] = [];
  const taken = new Set(existing.map((a) => a.name));
  let count = existing.length;

  for (const file of files) {
    const name = file.name;
    if (!ALLOWED_MIME.has(file.type)) {
      rejected.push({ name, reason: i18n.t("chat:image.reason.notImage") });
      continue;
    }
    if (taken.has(name)) {
      rejected.push({ name, reason: i18n.t("chat:attachment.reason.duplicate") });
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      rejected.push({
        name,
        reason: i18n.t("chat:attachment.reason.tooLarge", { max: formatBytes(MAX_IMAGE_BYTES) }),
      });
      continue;
    }
    if (count >= MAX_IMAGES) {
      rejected.push({ name, reason: i18n.t("chat:image.reason.countLimit", { max: MAX_IMAGES }) });
      continue;
    }
    let dataUrl: string;
    try {
      dataUrl = await toDataUrl(file);
    } catch {
      rejected.push({ name, reason: i18n.t("chat:attachment.reason.readError") });
      continue;
    }
    accepted.push({ name, mime: file.type, size: file.size, dataUrl });
    taken.add(name);
    count += 1;
  }

  return { accepted, rejected };
}
