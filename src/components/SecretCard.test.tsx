// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as hermesApi from "../lib/hermesApi";
import { SecretCard } from "./SecretCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const save = (extra = {}) =>
  vi.spyOn(hermesApi, "saveProfileSecret").mockResolvedValue({ ok: true, key: "X", sharedWith: ["mia"], shareFailed: [], ...extra });
const press = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Sicher übergeben" })));

describe("SecretCard", () => {
  it("asks one plain question and gives the answer to all bots", async () => {
    const spy = save();
    const onSaved = vi.fn();
    render(<SecretCard profileName="lea" botLabel="Lea" fields={[{ keyName: "COCKPIT_PIN", prompt: "PIN für das Cockpit", explicit: true }]} onSaved={onSaved} onClose={() => {}} />);
    expect(screen.getByText("Lea braucht Zugang")).toBeTruthy();
    // Nothing technical and nothing to choose.
    expect(document.body.textContent).not.toMatch(/COCKPIT_PIN|\.env/);
    expect(document.querySelectorAll("input")).toHaveLength(1);
    const input = screen.getByLabelText("PIN für das Cockpit") as HTMLInputElement;
    expect([input.type, input.inputMode]).toEqual(["password", "numeric"]);
    fireEvent.change(input, { target: { value: "0000" } });
    await press();
    expect(spy).toHaveBeenCalledWith("lea", "COCKPIT_PIN", "0000", true);
    expect(onSaved).toHaveBeenCalledWith(["COCKPIT_PIN"], { sharedWith: ["mia"], shareFailed: [] });
  });

  it("saves every field of a form and keeps a guessed name with the asking bot", async () => {
    const spy = save();
    render(
      <SecretCard profileName="nina" botLabel="Nina" formTitle="NAS" onSaved={() => {}} onClose={() => {}} fields={[
        { keyName: "NAS_USERNAME", prompt: "Benutzername", explicit: true },
        { keyName: "SERVICE_PASSWORD", prompt: "Passwort", explicit: false },
      ]} />
    );
    expect((screen.getByLabelText("Benutzername") as HTMLInputElement).type).toBe("text");
    fireEvent.change(screen.getByLabelText("Benutzername"), { target: { value: "alex" } });
    expect((screen.getByRole("button", { name: "Sicher übergeben" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Passwort"), { target: { value: "geheim" } });
    await press();
    expect(spy.mock.calls).toEqual([["nina", "NAS_USERNAME", "alex", true], ["nina", "SERVICE_PASSWORD", "geheim", false]]);
  });

  it("finds the name itself when the user hands something over unasked", async () => {
    const spy = save();
    render(<SecretCard profileName="lea" botLabel="Lea" onSaved={() => {}} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Wofür ist es?"), { target: { value: "Nova Cockpit für Büro" } });
    fireEvent.change(screen.getByLabelText("Passwort, PIN oder Schlüssel"), { target: { value: "0000" } });
    await press();
    expect(spy).toHaveBeenCalledWith("lea", "NOVA_COCKPIT_FUER_BUERO", "0000", true);
  });

  it("keeps the entry and says so when saving fails", async () => {
    vi.spyOn(hermesApi, "saveProfileSecret").mockRejectedValue(new Error("Keine Verbindung"));
    const onSaved = vi.fn();
    render(<SecretCard profileName="lea" botLabel="Lea" fields={[{ keyName: "A_PIN", prompt: "PIN", explicit: true }]} onSaved={onSaved} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "0000" } });
    await press();
    expect(screen.getByRole("alert").textContent).toBe("Keine Verbindung");
    expect((screen.getByLabelText("PIN") as HTMLInputElement).value).toBe("0000");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("offers 1Password only when it is connected", async () => {
    const ready = vi.spyOn(hermesApi, "fetchOnePasswordReady").mockResolvedValue(true);
    const onLookUp = vi.fn();
    const card = () => <SecretCard profileName="lea" botLabel="Lea" fields={[{ keyName: "A_PIN", prompt: "PIN", explicit: true }]} onSaved={() => {}} onLookUp={onLookUp} onClose={() => {}} />;
    render(card());
    fireEvent.click(await screen.findByRole("button", { name: "Liegt in 1Password" }));
    expect(onLookUp).toHaveBeenCalledTimes(1);
    cleanup();
    ready.mockRejectedValue(new Error("offline"));
    render(card());
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Liegt in 1Password" })).toBeNull();
  });

  it("recognises a 1Password token without being told", async () => {
    const spy = save();
    render(<SecretCard profileName="lea" botLabel="Lea" onSaved={() => {}} onClose={() => {}} />);
    const token = `ops_${"a".repeat(40)}`;
    fireEvent.change(screen.getByLabelText("Passwort, PIN oder Schlüssel"), { target: { value: token } });
    await press();
    expect(spy).toHaveBeenCalledWith("lea", "OP_SERVICE_ACCOUNT_TOKEN", token, true);
  });
});
