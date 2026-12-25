import "@testing-library/jest-dom/vitest";

import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

import i18n from "@/i18n";

// Langue déterministe pour les tests (le détecteur piocherait sinon dans
// navigator.language de jsdom). Les assertions portent sur le catalogue fr.
await i18n.changeLanguage("fr");

// Démonte les composants rendus entre chaque test (évite les fuites de DOM).
afterEach(() => {
  cleanup();
});
