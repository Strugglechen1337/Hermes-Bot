import { describe, expect, it } from "vitest";
import { askInText, findOpenAsk, keyFromPurpose, secretSavedText } from "./secretAsk";

const bot = (content: string, streaming = false) => ({ role: "assistant" as const, content, streaming });
const user = (content: string) => ({ role: "user" as const, content });
const ASK = "Mir fehlt noch die PIN.\n[SECRET_REQUEST: COCKPIT_PIN | PIN für das Cockpit]";

describe("findOpenAsk", () => {
  it("finds a question asked while the chat was closed", () => {
    expect(findOpenAsk([user("Lies das Cockpit"), bot(ASK)])?.form?.fields[0]).toMatchObject({ keyName: "COCKPIT_PIN", prompt: "PIN für das Cockpit" });
  });
  it("is not hidden by routine reports and messages of other bots", () => {
    const routine = '[Cronjob "Morgen" output — scheduled job, not the user. Review it.]\n\nHeute nichts.';
    expect(findOpenAsk([user("Los"), bot(ASK), user(routine), bot("[SILENT]"), user("Message from 🤖 Mia (@mia-einkauf): Hallo"), bot("Danke!")])?.form).toBeTruthy();
  });
  it("is settled once the user wrote again", () => {
    expect(findOpenAsk([bot(ASK), user(secretSavedText(["COCKPIT_PIN"]))])).toBeNull();
    expect(findOpenAsk([bot(ASK), user("Lass gut sein"), bot("Ok.")])).toBeNull();
  });
  it("waits for the end of an answer and ignores mere talk about passwords", () => {
    expect(findOpenAsk([bot(ASK, true)])).toBeNull();
    expect(findOpenAsk([bot("Bitte gib mir dein Passwort für GitHub.")])).toBeNull();
  });
  it("finds vault questions too", () => {
    expect(findOpenAsk([bot("[VAULT_REQUEST: login | Shop-Login | https://www.example.test]")])?.vault?.origin).toBe("https://www.example.test");
  });
});

it("names a login after what it is for", () => {
  expect(["Nova Cockpit", "HASS_TOKEN", "Büro-WLAN (Gäste)", "2. Router", "!!"].map(keyFromPurpose)).toEqual(["NOVA_COCKPIT", "HASS_TOKEN", "BUERO_WLAN_GAESTE", "ROUTER", ""]);
});
it("reads a question out of a group message", () => {
  expect(askInText(ASK)?.fields).toHaveLength(1);
  expect(askInText("Alles gut")).toBeNull();
});
