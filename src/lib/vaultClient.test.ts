import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hermesWs } from "./hermesWs";
import { addVaultLogin, isOwnVaultItem, removeVaultItemEverywhere, type VaultItemMeta } from "./vaultClient";

type Args = { profile?: string; id?: string };
let vaults: Record<string, VaultItemMeta[]>;
let broken: Set<string>;

const login = (id: string, more: Partial<VaultItemMeta> = {}): VaultItemMeta => ({
  id,
  kind: "login",
  label: "Shop",
  origin: "https://shop.example",
  identifier: "ich@example.org",
  ...more,
});

beforeEach(() => {
  broken = new Set();
  vi.spyOn(hermesWs, "call").mockImplementation((async (method: string, params: Args = {}) => {
    const profile = params.profile ?? "default";
    if (broken.has(profile)) throw new Error(`${profile} antwortet nicht`);
    vaults[profile] ??= [];
    if (method === "vault.list") return { items: vaults[profile] };
    if (method === "vault.add") {
      vaults[profile].push(login(`${profile}-neu`));
      return { id: `${profile}-neu` };
    }
    const before = vaults[profile].length;
    vaults[profile] = vaults[profile].filter((x) => x.id !== params.id);
    return { removed: vaults[profile].length < before };
  }) as typeof hermesWs.call);
});
afterEach(() => vi.restoreAllMocks());

it("deletes the copies in the other bots' vaults, too, and nothing that only looks similar", async () => {
  vaults = {
    default: [login("a1")],
    mika: [login("b1"), login("b2", { identifier: "zweites@example.org" }), login("b3", { backend: "onepassword" })],
    lea: [login("c1", { origin: "https://anderer.example" })],
  };
  await expect(removeVaultItemEverywhere(vaults.default[0], ["default", "mika", "lea"])).resolves.toEqual({ copies: 1, failed: [] });
  expect(vaults.default).toEqual([]);
  expect(vaults.mika.map((x) => x.id)).toEqual(["b2", "b3"]);
  expect(vaults.lea.map((x) => x.id)).toEqual(["c1"]);
});

it("keeps the visible entry while a bot may still have a copy, so deleting can be tried again", async () => {
  vaults = { default: [login("a1")], mika: [login("b1")], lea: [login("c1")] };
  const item = vaults.default[0];
  broken.add("lea");
  await expect(removeVaultItemEverywhere(item, ["mika", "lea"])).resolves.toEqual({ copies: 1, failed: ["lea"] });
  expect(vaults.default).toHaveLength(1);
  broken.clear();
  await expect(removeVaultItemEverywhere(item, ["mika", "lea"])).resolves.toEqual({ copies: 1, failed: [] });
  expect([vaults.default, vaults.mika, vaults.lea]).toEqual([[], [], []]);
});

it("does not claim success when the main vault kept it, but accepts that it is already gone", async () => {
  vaults = { default: [] };
  await expect(removeVaultItemEverywhere(login("weg"), [])).resolves.toEqual({ copies: 0, failed: [] });
  const stubborn = login("bleibt");
  vi.mocked(hermesWs.call).mockImplementation((async (method: string) =>
    method === "vault.list" ? { items: [stubborn] } : { removed: false }) as typeof hermesWs.call);
  await expect(removeVaultItemEverywhere(stubborn, [])).rejects.toThrow("nicht entfernt");
});

it("needs the first bot to save a login and names the others that did not", async () => {
  vaults = {};
  const payload = { kind: "login" as const, label: "Shop", secret: {} };
  broken.add("lea");
  await expect(addVaultLogin(["default", "mika", "lea"], payload)).resolves.toEqual({
    savedProfiles: ["default", "mika"],
    failedProfiles: ["lea"],
  });
  broken.add("default");
  await expect(addVaultLogin(["default", "mika"], payload)).rejects.toThrow("default antwortet nicht");
});

it("offers deleting only for Hermes' own entries", () => {
  expect(isOwnVaultItem(login("a"))).toBe(true);
  expect(isOwnVaultItem(login("a", { backend: "local" }))).toBe(true);
  expect(isOwnVaultItem(login("a", { backend: "onepassword" }))).toBe(false);
});
