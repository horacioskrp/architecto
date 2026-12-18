// Helpers PKCE (RFC 7636) pour le navigateur (WebCrypto), purs et testables.

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomBytes(length: number): Uint8Array {
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return array;
}

/** `code_verifier` : 43 caractères base64url (32 octets aléatoires). */
export function createVerifier(): string {
  return base64url(randomBytes(32));
}

/** `code_challenge` = base64url(SHA-256(verifier)) — méthode S256. */
export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

/** `state` anti-CSRF : 22 caractères base64url (16 octets aléatoires). */
export function randomState(): string {
  return base64url(randomBytes(16));
}
