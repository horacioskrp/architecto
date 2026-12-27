import { describe, expect, it } from "vitest";

import { quotaRatio } from "./charts";

describe("quotaRatio", () => {
  it("renvoie null quand il n'y a pas de plafond (illimité)", () => {
    expect(quotaRatio(1000, null)).toBeNull();
  });

  it("calcule la part consommée sous le plafond", () => {
    expect(quotaRatio(250, 1000)).toBe(0.25);
    expect(quotaRatio(0, 1000)).toBe(0);
  });

  it("borne le ratio à 1 en cas de dépassement", () => {
    expect(quotaRatio(1500, 1000)).toBe(1);
    expect(quotaRatio(1000, 1000)).toBe(1);
  });

  it("gère un plafond nul : 0 si rien consommé, saturé sinon", () => {
    expect(quotaRatio(0, 0)).toBe(0);
    expect(quotaRatio(5, 0)).toBe(1);
  });
});
