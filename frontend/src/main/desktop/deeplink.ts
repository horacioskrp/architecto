// Protocole personnalisé `architecto://` — permet de focaliser l'app ou de
// déclencher une action depuis un lien externe ou une seconde instance.

export const PROTOCOL = "architecto";

export type DeepLinkAction = { type: "new-conversation" } | { type: "focus" };

/** Analyse une URL `architecto://…` en action (null si ce n'est pas notre schéma). */
export function parseDeepLink(input: string): DeepLinkAction | null {
  const prefix = `${PROTOCOL}://`;
  if (!input.startsWith(prefix)) return null;
  let host: string;
  try {
    host = new URL(input).host.toLowerCase();
  } catch {
    // Tolère `architecto://new` même si l'autorité n'est pas une URL valide.
    host = input.slice(prefix.length).split(/[/?#]/)[0].toLowerCase();
  }
  switch (host) {
    case "new":
    case "new-conversation":
      return { type: "new-conversation" };
    default:
      // Tout autre lien (y compris `architecto://`) ne fait que ramener l'app.
      return { type: "focus" };
  }
}

/**
 * Repère un argument deep-link dans argv (Windows/Linux : le lien est passé en
 * ligne de commande à la seconde instance).
 */
export function deepLinkFromArgv(argv: readonly string[]): DeepLinkAction | null {
  const arg = argv.find((a) => a.startsWith(`${PROTOCOL}://`));
  return arg ? parseDeepLink(arg) : null;
}
