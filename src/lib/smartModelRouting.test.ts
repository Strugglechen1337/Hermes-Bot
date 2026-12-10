import { describe, expect, it } from "vitest";
import type { HermesModelOptionProvider } from "../../shared/types";
import {
  buildAutoAssignPlan,
  buildSmartOptimizationDiff,
  classifyBotModelTier,
  detectBotModelUpgrades,
  recommendGptModelForBot,
} from "./smartModelRouting";

const SAMPLE_PROVIDERS: HermesModelOptionProvider[] = [
  {
    slug: "openai-codex",
    name: "OpenAI Codex",
    is_current: true,
    featured_models: ["gpt-6.2-astra", "gpt-6.1-terra", "gpt-6-luna", "gpt-5.4-mini"],
    models: ["gpt-6.2-astra", "gpt-6.1-terra", "gpt-6-luna", "gpt-5.4-mini", "gpt-5.4-nano"],
  },
  {
    slug: "anthropic",
    name: "Anthropic",
    is_current: false,
    featured_models: ["claude-sonnet-4.6"],
    models: ["claude-sonnet-4.6"],
  },
];

describe("smartModelRouting", () => {
  it("uses Gut & Sparsam (smart_eco) by default: only coding on pro, IT/chief/research/alltag on balanced, mail/calendar/default on fast", () => {
    expect(classifyBotModelTier({ name: "anna-coding" }, "smart_eco").tier).toBe("pro");
    expect(classifyBotModelTier({ name: "clara-it" }, "smart_eco").tier).toBe("balanced");
    expect(classifyBotModelTier({ name: "nova-chief" }, "smart_eco").tier).toBe("balanced");
    expect(classifyBotModelTier({ name: "nina-recherche" }, "smart_eco").tier).toBe("balanced");
    expect(classifyBotModelTier({ name: "mia-einkauf" }, "smart_eco").tier).toBe("balanced");
    expect(classifyBotModelTier({ name: "lea-news" }, "smart_eco").tier).toBe("balanced");

    expect(classifyBotModelTier({ name: "default" }, "smart_eco").tier).toBe("fast");
    expect(classifyBotModelTier({ name: "lena-kalender" }, "smart_eco").tier).toBe("fast");
    expect(
      classifyBotModelTier({ name: "mika", description: "Prüft Gmail-Posteingang und DHL Pakete" }, "smart_eco").tier
    ).toBe("fast");
  });

  it("supports ultra_eco (no flagship) and power (flagship for coding/IT/chief/research) strategies", () => {
    expect(classifyBotModelTier({ name: "anna-coding" }, "ultra_eco").tier).toBe("balanced");
    expect(classifyBotModelTier({ name: "lea-news" }, "ultra_eco").tier).toBe("fast");
    expect(classifyBotModelTier({ name: "emma" }, "ultra_eco").tier).toBe("fast");

    expect(classifyBotModelTier({ name: "anna-coding" }, "power").tier).toBe("pro");
    expect(classifyBotModelTier({ name: "clara-it" }, "power").tier).toBe("pro");
    expect(classifyBotModelTier({ name: "nova-chief" }, "power").tier).toBe("pro");
    expect(classifyBotModelTier({ name: "nina-recherche" }, "power").tier).toBe("pro");
    expect(classifyBotModelTier({ name: "default" }, "power").tier).toBe("fast");
  });

  it("recommends verified openai-codex GPT tiers and never picks unentitled gpt-5.4-mini/nano", () => {
    const anna = recommendGptModelForBot({ name: "anna-coding" }, SAMPLE_PROVIDERS, "smart_eco");
    expect(anna?.provider).toBe("openai-codex");
    expect(anna?.model).toBe("gpt-6.2-astra");

    const clara = recommendGptModelForBot({ name: "clara-it" }, SAMPLE_PROVIDERS, "smart_eco");
    expect(clara?.model).toBe("gpt-6.1-terra");

    const lena = recommendGptModelForBot({ name: "lena-kalender" }, SAMPLE_PROVIDERS, "smart_eco");
    expect(lena?.model).toBe("gpt-6-luna");
  });

  it("builds a complete auto-assign plan and optimization diff across profiles", () => {
    const profiles = [
      { name: "anna-coding", display_name: "Anna", model: "gpt-6.2-astra" },
      { name: "clara-it", display_name: "Clara", model: "gpt-6.2-astra" },
      { name: "lena-kalender", display_name: "Lena", model: "gpt-6-luna" },
    ];
    const plan = buildAutoAssignPlan(profiles, SAMPLE_PROVIDERS, "smart_eco");
    expect(plan.map((p) => p.recommendation.model)).toEqual([
      "gpt-6.2-astra",
      "gpt-6.1-terra",
      "gpt-6-luna",
    ]);

    const diff = buildSmartOptimizationDiff(profiles, SAMPLE_PROVIDERS, "smart_eco");
    expect(diff).toHaveLength(1);
    expect(diff[0].profileName).toBe("clara-it");
    expect(diff[0].recommendation.model).toBe("gpt-6.1-terra");
  });

  it("automatically prefers newer future model releases and detects upgrades per bot", () => {
    const futureProviders: HermesModelOptionProvider[] = [
      {
        slug: "openai-codex",
        name: "OpenAI Codex",
        is_current: true,
        featured_models: ["gpt-6.1-sol", "gpt-6.4-astra", "gpt-7-terra", "gpt-6.5-luna"],
        models: ["gpt-6.1-sol", "gpt-6.4-astra", "gpt-6.1-terra", "gpt-7-terra", "gpt-6-luna", "gpt-6.5-luna"],
      },
    ];
    const upgrades = detectBotModelUpgrades(
      [
        { name: "anna-coding", display_name: "Anna", model: "gpt-6.1-sol" },
        { name: "mia-einkauf", display_name: "Mia", model: "gpt-7-terra" },
        { name: "lena-kalender", display_name: "Lena", model: "gpt-6-luna" },
        { name: "claude-bot", display_name: "Claude", provider: "anthropic", model: "claude-sonnet-4-5" },
        { name: "gemini-bot", display_name: "Gemini", provider: "google", model: "gemini-2.5-pro" },
      ],
      futureProviders,
      "smart_eco"
    );
    expect(upgrades).toHaveLength(2);
    expect(upgrades[0].profileName).toBe("anna-coding");
    expect(upgrades[0].recommendation.model).toBe("gpt-6.4-astra");
    expect(upgrades[1].profileName).toBe("lena-kalender");
    expect(upgrades[1].recommendation.model).toBe("gpt-6.5-luna");
  });
});
