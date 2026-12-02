import { describe, expect, it } from "vitest";
import {
  detectBotSecretForm,
  detectBotSecretRequest,
  detectBotVaultRequest,
  detectBotVerifyRequest,
  extractInlineChoiceCard,
  extractPackageCards,
  extractPocketPages,
  extractProductDeals,
  isPlaintextFormFieldKey,
  parseCronjobResponseMessage,
  isPackagePlaceholder,
  stripSecretRequestTag,
} from "./secretDetection";

describe("secretDetection", () => {
  it("detects [VERIFY_REQUEST] cards for one-time codes and in-app approvals and strips the tag", () => {
    const code = detectBotVerifyRequest(
      "Amazon will einen Code. [VERIFY_REQUEST: code | Code aus der SMS eingeben]"
    );
    expect(code).toEqual({ kind: "code", prompt: "Code aus der SMS eingeben" });
    const approve = detectBotVerifyRequest("Bitte bestätigen [VERIFY_REQUEST: approve]");
    expect(approve?.kind).toBe("approve");
    expect(approve?.prompt).toMatch(/App/);
    expect(detectBotVerifyRequest("kein Tag")).toBeNull();
    expect(stripSecretRequestTag("Hallo [VERIFY_REQUEST: code | x]")).toBe("Hallo");
  });

  it("detects explicit [SECRET_REQUEST: KEY | Prompt] tags and normalizes Home Assistant to HASS_TOKEN", () => {
    const res = detectBotSecretRequest(
      "Ich verbinde mich gern. [SECRET_REQUEST: HOME_ASSISTANT_TOKEN | Home Assistant Long-Lived Token]"
    );
    expect(res).toEqual({
      keyName: "HASS_TOKEN",
      prompt: "Home Assistant Long-Lived Token",
      explicit: true,
    });
    const svc = detectBotSecretRequest(
      "Für Home Assistant brauche ich [SECRET_REQUEST: SERVICE_TOKEN | Home Assistant Zugriff]"
    );
    expect(svc?.keyName).toBe("HASS_TOKEN");
    expect(
      stripSecretRequestTag(
        "Ich verbinde mich gern. [SECRET_REQUEST: HOME_ASSISTANT_TOKEN | Prompt]"
      )
    ).toBe("Ich verbinde mich gern.");
  });

  it("detects multi-field [SECRET_FORM] + [SECRET_REQUEST] bundles and strips all tags", () => {
    const raw = [
      "Ich habe das günstigste Angebot gefunden. Bitte gib kurz deine Shop-Daten im gesicherten Formular ein:",
      "[SECRET_FORM: Shop-Zugangsdaten]",
      "[SECRET_REQUEST: SHOP_EMAIL | E-Mail-Adresse]",
      "[SECRET_REQUEST: SHOP_PASSWORD | Shop-Passwort]",
      "[SECRET_REQUEST: SHIPPING_ADDRESS | Lieferadresse]",
    ].join("\n");

    const form = detectBotSecretForm(raw);
    expect(form).not.toBeNull();
    expect(form?.title).toBe("Shop-Zugangsdaten");
    expect(form?.explicit).toBe(true);
    expect(form?.fields.map((f) => f.keyName)).toEqual([
      "SHOP_EMAIL",
      "SHOP_PASSWORD",
      "SHIPPING_ADDRESS",
    ]);
    expect(stripSecretRequestTag(raw)).toBe(
      "Ich habe das günstigste Angebot gefunden. Bitte gib kurz deine Shop-Daten im gesicherten Formular ein:"
    );
  });

  it("classifies sensitive vs plaintext form keys safely", () => {
    expect(isPlaintextFormFieldKey("SHOP_EMAIL")).toBe(true);
    expect(isPlaintextFormFieldKey("SHIPPING_ADDRESS")).toBe(true);
    expect(isPlaintextFormFieldKey("SHOP_PASSWORD")).toBe(false);
    expect(isPlaintextFormFieldKey("HASS_TOKEN")).toBe(false);
    expect(isPlaintextFormFieldKey("CARD_CVV")).toBe(false);
    expect(isPlaintextFormFieldKey("PAYMENT_IBAN")).toBe(false);
  });

  it("detects explicit and natural [VAULT_REQUEST] cards for payment, address, and login", () => {
    const explicit = detectBotVaultRequest(
      "Bitte hinterlege deine Karte sicher: [VAULT_REQUEST: payment | Kreditkarte für MediaMarkt]"
    );
    expect(explicit).toEqual({
      kind: "payment",
      prompt: "Kreditkarte für MediaMarkt",
      origin: undefined,
      explicit: true,
    });

    const login = detectBotVaultRequest(
      "[VAULT_REQUEST: login | MediaMarkt Konto | https://www.mediamarkt.de]"
    );
    expect(login?.kind).toBe("login");
    expect(login?.origin).toBe("https://www.mediamarkt.de");

    const natural = detectBotVaultRequest(
      "Die Bestellung steht fertig an der Kasse. Zum Bezahlen fehlt mir noch eine Karte – trag sie bitte ins sichere Formular ein."
    );
    expect(natural?.kind).toBe("payment");
    expect(natural?.explicit).toBe(false);
  });

  it("extracts [DEAL_CARD] entries (including optional image URL) and strips them from prose", () => {
    const raw =
      "Hier ist der aktuelle Bestpreis:\n" +
      "[DEAL_CARD: BeispielShop DE | PS5 Spiel (Disc) | 24,99 € | 65,00 € | https://example.com/product]\n" +
      "[DEAL_CARD: OTTO | Beispiel-Artikel | 14,99 € | 20,00 € | https://otto.example/p | https://cdn.example/p.jpg]";
    const deals = extractProductDeals(raw);
    expect(deals).toEqual([
      {
        shop: "BeispielShop DE",
        title: "PS5 Spiel (Disc)",
        price: "24,99 €",
        oldPrice: "65,00 €",
        url: "https://example.com/product",
      },
      {
        shop: "OTTO",
        title: "Beispiel-Artikel",
        price: "14,99 €",
        oldPrice: "20,00 €",
        url: "https://otto.example/p",
        imageUrl: "https://cdn.example/p.jpg",
      },
    ]);
    expect(stripSecretRequestTag(raw)).toBe("Hier ist der aktuelle Bestpreis:");
  });

  it("extracts [POCKET_PAGE] briefing cards and strips the directive from prose", () => {
    const raw =
      "Dein Tagesbriefing ist fertig!\n[POCKET_PAGE: tagesbriefing-20261126-a1b2c3 | Dein Tagesbriefing | Welt, Wirtschaft & Wetter in 3 Minuten]";
    expect(extractPocketPages(raw)).toEqual([
      {
        id: "tagesbriefing-20261126-a1b2c3",
        title: "Dein Tagesbriefing",
        summary: "Welt, Wirtschaft & Wetter in 3 Minuten",
      },
    ]);
    expect(stripSecretRequestTag(raw)).toBe("Dein Tagesbriefing ist fertig!");

    const fromUrl = extractPocketPages(
      "Hier ist dein Board: https://hermes.example/api/pocket/pages/morning-board-20261127-abc123"
    );
    expect(fromUrl).toHaveLength(1);
    expect(fromUrl[0].id).toBe("morning-board-20261127-abc123");
  });

  it("extracts [PACKAGE_CARD] tracking cards with auto carrier URL and strips directive", () => {
    const raw =
      "Dein Paket ist unterwegs:\n" +
      "[PACKAGE_CARD: BeispielShop | Konsole Spiel | Versandt | Ankunft Mo. 30. Nov. | DHL | 123456 | 00340433919000000000]";
    const cards = extractPackageCards(raw);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      shop: "BeispielShop",
      product: "Konsole Spiel",
      status: "Versandt",
      eta: "Ankunft Mo. 30. Nov.",
      carrier: "DHL",
      orderNumber: "123456",
      trackingNumber: "00340433919000000000",
      progress: 52,
    });
    expect(cards[0].trackingUrl).toContain("dhl.de");
    expect(stripSecretRequestTag(raw)).toBe("Dein Paket ist unterwegs:");
  });

  it("detects natural German bot requests and extracts explicit or inferred env var names", () => {
    const explicitVar = detectBotSecretRequest(
      "Bitte hinterlege noch den Wert für `PIHOLE_API_KEY`, damit ich Pi-hole abfragen kann."
    );
    expect(explicitVar?.keyName).toBe("PIHOLE_API_KEY");

    const inferred = detectBotSecretRequest(
      "Ich brauche noch deinen Home Assistant Long-Lived Access Token, bitte gib ihn ein."
    );
    expect(inferred?.keyName).toBe("HASS_TOKEN");

    const securityAware = detectBotSecretRequest(
      "Gern – bitte nicht hier im Chat senden. Hinterlege das Token stattdessen lokal."
    );
    expect(securityAware?.keyName).toBe("SERVICE_API_TOKEN");
  });

  it("does not trigger on security refusals or past confirmations", () => {
    expect(
      detectBotSecretRequest(
        "Einen API-Schlüssel würde ich nicht ungeprüft über einen normalen Chat verschicken."
      )
    ).toBeNull();
    expect(
      detectBotSecretRequest("Dein Token wurde erfolgreich gespeichert.")
    ).toBeNull();
  });

  it("parses Cronjob Response wrappers and extracts inline multiple-choice cards", () => {
    const rawCron =
      "Cronjob Response: Kinderzimmer-Heizung nachfragen\n" +
      "(job_id: 376d544ef56c)\n" +
      "-------------\n\n" +
      "Hi Alex, soll ich die für die Nacht testweise gewünschten **20 °C im Kinderzimmer** dauerhaft in den Heizplan übernehmen?\n\n" +
      "Bis zu deiner Entscheidung ändere ich den Heizplan nicht.\n\n" +
      'To stop or manage this job, send me a new message (e.g. "stop reminder Kinderzimmer-Heizung nachfragen").';

    const parsed = parseCronjobResponseMessage(rawCron);
    expect(parsed?.jobName).toBe("Kinderzimmer-Heizung nachfragen");
    expect(parsed?.body).not.toContain("job_id:");
    expect(parsed?.body).not.toContain("To stop or manage this job");

    const autoCard = extractInlineChoiceCard(rawCron, true);
    expect(autoCard?.isExplicit).toBe(false);
    expect(autoCard?.choices).toEqual(["Ja, übernehmen", "Nein, nicht ändern"]);

    const explicitCard = extractInlineChoiceCard(
      "Kurze Frage:\n[CHOICE_CARD: Welche Temperatur soll gelten? | 20 °C behalten | 19 °C einstellen | Nicht ändern]",
      false
    );
    expect(explicitCard?.isExplicit).toBe(true);
    expect(explicitCard?.choices).toEqual(["20 °C behalten", "19 °C einstellen", "Nicht ändern"]);
    expect(stripSecretRequestTag("Text [CHOICE_CARD: Frage? | Ja | Nein]")).toBe("Text");

    // Alternative "X oder Y?" questions extract the actual options instead of bogus Ja/Nein
    const altCard = extractInlineChoiceCard(
      "Der Link führt zu einem Threads-Video. Was möchtest du damit machen – den Inhalt erklärt bekommen oder das Video herunterladen?",
      true
    );
    expect(altCard?.choices).toEqual([
      "Den Inhalt erklärt bekommen",
      "Das Video herunterladen",
    ]);

    // Open W-questions without explicit alternatives must NOT show bogus Ja/Nein
    expect(extractInlineChoiceCard("Was möchtest du heute kochen?", true)).toBeNull();
  });
});

describe("browser help tag", () => {
  it("detects and strips [BROWSER_HELP]", async () => {
    const { detectBotBrowserHelp, stripSecretRequestTag } = await import("./secretDetection");
    expect(detectBotBrowserHelp("Bitte lösen. [BROWSER_HELP: CAPTCHA lösen]")).toEqual({ prompt: "CAPTCHA lösen" });
    expect(detectBotBrowserHelp("[BROWSER_HELP]")?.prompt).toContain("Hilfe");
    expect(detectBotBrowserHelp("nichts")).toBeNull();
    expect(stripSecretRequestTag("Hallo [BROWSER_HELP: x]")).toBe("Hallo");
  });
});

describe("summary card tag", () => {
  it("parses Erledigt/Offen items and strips the tag", async () => {
    const { extractSummaryCards, stripSecretRequestTag } = await import("./secretDetection");
    const text = "Fertig! [SUMMARY: Erledigt: Preise verglichen; Bestellung vorbereitet | Offen: Zahlung bestätigen]";
    expect(extractSummaryCards(text)).toEqual([
      { done: ["Preise verglichen", "Bestellung vorbereitet"], open: ["Zahlung bestätigen"] },
    ]);
    expect(extractSummaryCards("[SUMMARY: Erledigt: nur eins]")).toEqual([{ done: ["nur eins"], open: [] }]);
    expect(extractSummaryCards("[SUMMARY: Blabla]")).toEqual([]);
    expect(stripSecretRequestTag(text)).toBe("Fertig!");
  });
});

describe("routine result handed to the bot", () => {
  it("drops the technical header and keeps the result with the routine's name", () => {
    const raw = '[Cronjob "Mika: Wichtige Mails melden" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]\n\nEine Sendung ist in Zustellung.\n[PACKAGE_CARD: Amazon | Kabel | In Zustellung]';
    const parsed = parseCronjobResponseMessage(raw);
    expect(parsed?.jobName).toBe("Mika: Wichtige Mails melden");
    expect(parsed?.body.startsWith("Eine Sendung ist in Zustellung.")).toBe(true);
    expect(parsed?.body).toContain("[PACKAGE_CARD:");
  });
});

describe("package card placeholders", () => {
  it("drops 'Unbekannt' and similar instead of showing them as carrier or tracking number", () => {
    const [card] = extractPackageCards("[PACKAGE_CARD: Amazon | Eiskratzer | Versendet | Di. 1. Dez. | Unbekannt | 302-4077776-3662746 | unbekannt |]");
    expect(card.carrier).toBe("Paketdienst");
    expect(card.trackingNumber).toBeUndefined();
    expect(card.orderNumber).toBe("302-4077776-3662746");
    expect(card.eta).toBe("Di. 1. Dez.");
    for (const v of ["Noch unbekannt", "-", "n/a", "offen", "?", "unbekannt…"]) expect(isPackagePlaceholder(v)).toBe(true);
    for (const v of ["DHL", "1Z999", "Mo. 30. Nov."]) expect(isPackagePlaceholder(v)).toBe(false);
  });
});

describe("checklist tag with nested brackets", () => {
  it("parses [x] and [ ] items without cutting off at the first closing bracket and strips cleanly", async () => {
    const { extractChecklists, stripSecretRequestTag } = await import("./secretDetection");
    const msg =
      "Aktualisiert!\n[CHECKLIST: Pakete | [x] Batteriepack | [ ] Schuhtrockner | [✓] Handschaufel | Streusalz]";
    expect(extractChecklists(msg)).toEqual([
      {
        id: "cl-pakete",
        title: "Pakete",
        items: [
          { text: "Batteriepack", checked: true },
          { text: "Schuhtrockner", checked: false },
          { text: "Handschaufel", checked: true },
          { text: "Streusalz", checked: false },
        ],
      },
    ]);
    expect(stripSecretRequestTag(msg)).toBe("Aktualisiert!");

    const multi =
      "[CHECKLIST: Eins | [x] A | [ ] B] dazwischen [CHECKLIST: Zwei | [ ] C]";
    expect(extractChecklists(multi)).toHaveLength(2);
    expect(stripSecretRequestTag(multi)).toBe("dazwischen");
  });
});
