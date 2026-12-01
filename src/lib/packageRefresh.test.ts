import { describe, expect, it } from "vitest";
import type { HermesCronJob } from "../../shared/types";
import { pickPackageRefreshJobs } from "./packageRefresh";

function makeJob(overrides: Partial<HermesCronJob> & { id: string }): HermesCronJob {
  return {
    enabled: true,
    profile_name: "mail-bot",
    name: "Routine",
    ...overrides,
  };
}

describe("pickPackageRefreshJobs", () => {
  it("picks enabled package routines and ignores paused ones", () => {
    const jobs: HermesCronJob[] = [
      makeJob({ id: "paused-pkg", enabled: false, name: "Pakete prüfen", prompt: "Update state/packages.json" }),
      makeJob({ id: "active-pkg", enabled: true, name: "Paket-Tracker", prompt: "Prüfe Versandmails und aktualisiere state/packages.json" }),
      makeJob({ id: "weather", enabled: true, name: "Wetterbericht", prompt: "Morgen-Wetter" }),
    ];

    const picked = pickPackageRefreshJobs(jobs, { allowedBots: ["mail-bot"] });
    expect(picked.map((j) => j.id)).toEqual(["active-pkg"]);
  });

  it("never picks routines from bots outside allowedBots (private bots)", () => {
    const jobs: HermesCronJob[] = [
      makeJob({ id: "priv-pkg", profile_name: "private-bot", name: "Pakete prüfen", prompt: "packages.json" }),
      makeJob({ id: "pub-pkg", profile_name: "mail-bot", name: "DHL Sendungen" }),
    ];

    const picked = pickPackageRefreshJobs(jobs, { allowedBots: ["mail-bot"] });
    expect(picked.map((j) => j.id)).toEqual(["pub-pkg"]);
  });

  it("prefers routines on bots that already own packages.json", () => {
    const jobs: HermesCronJob[] = [
      makeJob({ id: "other-pkg", profile_name: "shop-bot", name: "Versandstatus prüfen" }),
      makeJob({ id: "owner-pkg", profile_name: "mail-bot", name: "Pakete aktualisieren", prompt: "state/packages.json" }),
    ];

    const picked = pickPackageRefreshJobs(jobs, {
      packageBots: ["mail-bot"],
      allowedBots: ["mail-bot", "shop-bot"],
    });
    expect(picked.map((j) => j.id)).toEqual(["owner-pkg"]);
  });

  it("falls back to mail-check routines on the package bot if no routine explicitly mentions packages", () => {
    const jobs: HermesCronJob[] = [
      makeJob({ id: "mail-check", profile_name: "mail-bot", name: "Wichtige Mails melden", prompt: "Prüfe Posteingang über IMAP" }),
      makeJob({ id: "briefing", profile_name: "chief-bot", name: "Morgen-Briefing", prompt: "Fasse Nachrichten zusammen" }),
    ];

    const picked = pickPackageRefreshJobs(jobs, {
      packageBots: ["mail-bot"],
      allowedBots: ["mail-bot", "chief-bot"],
    });
    expect(picked.map((j) => j.id)).toEqual(["mail-check"]);
  });

  it("returns empty array when no matching enabled routine exists", () => {
    const jobs: HermesCronJob[] = [
      makeJob({ id: "briefing", profile_name: "chief-bot", name: "Morgen-Briefing" }),
    ];

    const picked = pickPackageRefreshJobs(jobs, { allowedBots: ["chief-bot"] });
    expect(picked).toEqual([]);
  });
});
