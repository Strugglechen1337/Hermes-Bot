import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HermesFallbackProvider } from "../../shared/types";

const api = vi.hoisted(() => ({
  fetchModelOptions: vi.fn(),
  fetchProfileFallback: vi.fn(),
  updateProfileFallback: vi.fn(),
}));
vi.mock("../lib/hermesApi", async (original) => ({ ...(await original<object>()), ...api }));
import { ModelPickerSheet } from "./ModelPickerSheet";

const anthropic = { provider: "anthropic", model: "claude-sonnet-5-5" };
const own = { provider: "openrouter", model: "eigenes-modell" };
const olderAnthropic = { provider: "anthropic", model: "claude-haiku-5-5" };
let saved: Record<string, HermesFallbackProvider[]>;
let broken: string[];

beforeEach(() => {
  broken = [];
  saved = { default: [anthropic], mika: [own], lea: [olderAnthropic, own], nova: [] };
  api.fetchModelOptions.mockResolvedValue({ provider: "openai", model: "gpt", providers: [{ slug: "openai", name: "OpenAI", models: ["gpt"] }] });
  api.fetchProfileFallback.mockImplementation(async (name: string) => {
    if (broken.includes(name)) throw new Error("offline");
    return structuredClone(saved[name] ?? []);
  });
  api.updateProfileFallback.mockImplementation(async (name: string, list: HermesFallbackProvider[]) => (saved[name] = list));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function open(onFallbackChanged = vi.fn()) {
  render(
    <ModelPickerSheet
      open
      profileName="mika"
      botLabel="Mika"
      allProfileNames={["mika", "lea", "nova"]}
      onSwitched={() => {}}
      onFallbackChanged={onFallbackChanged}
      onClose={() => {}}
    />
  );
  await act(async () => {});
  return onFallbackChanged;
}
const click = (name: RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

it("adds the Anthropic fallback for all bots behind their own ones", async () => {
  const changed = await open();
  await click(/Für alle Bots aktivieren/);
  expect(saved).toEqual({ default: [anthropic], mika: [own, anthropic], lea: [olderAnthropic, own], nova: [anthropic] });
  expect(api.updateProfileFallback).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenCalledWith([own, anthropic]);
  expect(screen.getByText(/bei allen 3 Bots/)).toBeTruthy();
});

it("leaves a bot alone whose list cannot be loaded, and names it", async () => {
  await open();
  broken = ["lea"];
  await click(/Für alle Bots aktivieren/);
  expect(saved.lea).toEqual([olderAnthropic, own]);
  expect(saved.nova).toEqual([anthropic]);
  expect(screen.getByText(/Bei lea hat es nicht geklappt/)).toBeTruthy();
});

it("does not replace own fallbacks when the list could not be loaded at first", async () => {
  broken = ["mika"];
  await open();
  await click(/^Anthropic aktivieren/);
  expect(api.updateProfileFallback).not.toHaveBeenCalled();
  broken = [];
  await click(/^Anthropic aktivieren/);
  expect(saved.mika).toEqual([anthropic, own]);
  await click(/^Fallback ausschalten/);
  expect(saved.mika).toEqual([own]);
});
