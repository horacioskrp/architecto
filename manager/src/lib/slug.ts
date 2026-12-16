/** Dérive un slug URL-safe à partir d'un nom libre (accents retirés, tirets). */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // accents
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-") // tout le reste -> tiret
    .replace(/^-+|-+$/g, "") // tirets de bord
    .slice(0, 255);
}
