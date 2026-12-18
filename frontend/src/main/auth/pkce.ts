// Helpers PKCE (RFC 7636) — purs, sans dépendance Electron, donc testables.
import { createHash, randomBytes } from "node:crypto";

function base64url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

/** `code_verifier` : 43 caractères base64url (32 octets aléatoires). */
export function createVerifier(): string {
  return base64url(randomBytes(32));
}

/** `code_challenge` = base64url(SHA-256(verifier)) — méthode S256. */
export function challengeFor(verifier: string): string {
  return base64url(createHash("sha256").update(verifier).digest());
}

/** `state` anti-CSRF : 22 caractères base64url (16 octets aléatoires). */
export function randomState(): string {
  return base64url(randomBytes(16));
}
