import { describe, expect, it } from "vitest";
import {
  buildRoutineRecommendations,
  classifyRoutineJobModel,
  recommendRoutineModelTier,
  resolveRoutineModelChoices,
} from "./routineModel";

describe("routineModel", () => {
  it("resolves live newest luna/terra models from openai-codex and keeps bot-default unpinned", () => {
    const choices = resolveRoutineModelChoices([
      {
        slug: "openai-codex",
        name: "OpenAI Codex",
        is_current: true,
        featured_models: ["gpt-6.2-astra", "gpt-6.1-terra", "gpt-6-luna"],
        models: ["gpt-5.6-luna", "gpt-6-luna", "gpt-6.3-luna", "gpt-6.1-terra"],
      },
    ]);
    expect(choices).toHaveLength(3);
    expect(choices[0]).toMatchObject({ tier: "fast", model: "gpt-6.3-luna", provider: "openai-codex" });
    expect(choices[1]).toMatchObject({ tier: "balanced", model: "gpt-6.1-terra", provider: "openai-codex" });
    expect(choices[2]).toMatchObject({ tier: "bot", model: null, provider: null });
  });

  it("classifies unpinned, luna, terra, script, and custom routine jobs cleanly", () => {
    expect(classifyRoutineJobModel({ model: null })).toEqual({ tier: "bot", badge: "Bot-Modell" });
    expect(classifyRoutineJobModel({ model: "gpt-6-luna" })).toEqual({ tier: "fast", badge: "Luna" });
    expect(classifyRoutineJobModel({ model: "gpt-6.1-terra" })).toEqual({ tier: "balanced", badge: "Terra" });
    expect(classifyRoutineJobModel({ model: "claude-sonnet-5-5" })).toEqual({ tier: "custom", badge: "claude-sonnet-5-5" });
    expect(classifyRoutineJobModel({ model: null, no_agent: true })).toEqual({ tier: "script", badge: "Skript" });
  });

  it("recommends Luna for high-frequency or reminder routines, Terra for briefings/deals, and Bot-Modell for complex security/IT analysis", () => {
    expect(recommendRoutineModelTier({ name: "Mika: Wichtige Mails", schedule: "*/15 * * * *" }).tier).toBe("fast");
    expect(recommendRoutineModelTier({ name: "Geburtstag Erinnerung", schedule: "0 9 11 2 *" }).tier).toBe("fast");
    expect(recommendRoutineModelTier({ name: "Morgenbriefing & News", schedule: "0 5 * * *" }).tier).toBe("balanced");
    expect(recommendRoutineModelTier({ name: "Preiswächter PS Portal", schedule: "0 18 * * *" }).tier).toBe("balanced");
    expect(recommendRoutineModelTier({ name: "Kritische IT-Sicherheitslücken", schedule: "0 8,18 * * *" }).tier).toBe("bot");
  });

  it("builds actionable recommendations only for routines that differ from their recommended tier", () => {
    const choices = resolveRoutineModelChoices();
    const recs = buildRoutineRecommendations(
      [
        { id: "1", name: "Mika Mailcheck", schedule_display: "*/15 * * * *", enabled: true, model: "gpt-6-luna" },
        { id: "2", name: "Zählerstände Sonntag", schedule_display: "0 10 * * 0", enabled: true, model: null },
        { id: "3", name: "Skript-Job", schedule_display: "0 3 * * *", enabled: true, no_agent: true },
      ],
      choices,
      () => "clara-it"
    );
    expect(recs).toHaveLength(1);
    expect(recs[0].job.id).toBe("2");
    expect(recs[0].recommended.tier).toBe("fast");
  });
});
