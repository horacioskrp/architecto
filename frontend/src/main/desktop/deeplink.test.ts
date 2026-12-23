// @vitest-environment node
import { describe, expect, it } from "vitest";

import { deepLinkFromArgv, parseDeepLink, PROTOCOL } from "./deeplink";

describe("parseDeepLink", () => {
  it("renvoie null hors du schéma architecto://", () => {
    expect(parseDeepLink("https://example.com")).toBeNull();
    expect(parseDeepLink("foo")).toBeNull();
  });

  it("architecto://new → nouvelle conversation", () => {
    expect(parseDeepLink(`${PROTOCOL}://new`)).toEqual({ type: "new-conversation" });
    expect(parseDeepLink(`${PROTOCOL}://new-conversation`)).toEqual({
      type: "new-conversation",
    });
  });

  it("architecto:// ou lien inconnu → focus", () => {
    expect(parseDeepLink(`${PROTOCOL}://`)).toEqual({ type: "focus" });
    expect(parseDeepLink(`${PROTOCOL}://autre/chose`)).toEqual({ type: "focus" });
  });
});

describe("deepLinkFromArgv", () => {
  it("extrait le lien d'argv (seconde instance Windows/Linux)", () => {
    const argv = ["electron.exe", "--flag", `${PROTOCOL}://new`];
    expect(deepLinkFromArgv(argv)).toEqual({ type: "new-conversation" });
  });

  it("null si aucun argument deep-link", () => {
    expect(deepLinkFromArgv(["electron.exe", "main.js"])).toBeNull();
  });
});
