import { describe, expect, it } from "vitest";
import { classifyRoutineJobModel, resolveRoutineModelChoices } from "./routineModel";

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
});
