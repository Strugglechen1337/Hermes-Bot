import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";
import * as vault from "../lib/vaultClient";
import { CredentialVaultSheet } from "./CredentialVaultSheet";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const profiles = [{ name: "mika" }, { name: "lea" }] as HermesProfile[];
const items: vault.VaultItemMeta[] = [
  { id: "a", kind: "login", label: "Shop", origin: "https://shop.example", identifier: "ich@example.org", backend: "local" },
  { id: "b", kind: "login", label: "Fremder Eintrag", backend: "onepassword" },
];

it("asks before deleting and then deletes for all bots", async () => {
  vi.spyOn(vault, "listVaultItems").mockResolvedValue(items);
  const remove = vi.spyOn(vault, "removeVaultItemEverywhere").mockResolvedValueOnce({ copies: 1, failed: ["lea"] });
  remove.mockResolvedValue({ copies: 1, failed: [] });
  render(<CredentialVaultSheet open wsState="connected" publicProfiles={profiles} onClose={vi.fn()} />);

  fireEvent.click(await screen.findByLabelText("Shop entfernen"));
  expect(remove).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Fremder Eintrag entfernen")).toBeNull();
  fireEvent.click(screen.getByText("Wirklich?"));
  expect(await screen.findByText(/nicht löschen: lea/)).toBeTruthy();
  expect(screen.getByText("Shop")).toBeTruthy();

  fireEvent.click(screen.getByLabelText("Shop entfernen"));
  fireEvent.click(screen.getByText("Wirklich?"));
  expect(await screen.findByText(/wurde gelöscht, auch bei deinen anderen Bots/)).toBeTruthy();
  expect(screen.queryByText("Shop")).toBeNull();
  expect(remove).toHaveBeenLastCalledWith(items[0], ["mika", "lea"]);
});
