import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";

const api = vi.hoisted(() => ({ fetchBrowserAssignment: vi.fn(), fetchPushStatus: vi.fn() }));
vi.mock("../lib/hermesApi", () => ({ fetchBrowserAssignment: api.fetchBrowserAssignment }));
vi.mock("../lib/pushClient", () => ({ fetchPushStatus: api.fetchPushStatus }));

import { GettingStartedCard } from "./GettingStartedCard";

const profile = (name: string, withModel: boolean, isDefault = false) =>
  ({ name, is_default: isDefault, provider: withModel ? "openai-codex" : "", model: withModel ? "gpt" : "" }) as unknown as HermesProfile;

describe("GettingStartedCard", () => {
  beforeEach(() => {
    localStorage.clear();
    api.fetchBrowserAssignment.mockResolvedValue({ kind: "none", installed: false, private: false });
    api.fetchPushStatus.mockResolvedValue({ subscribed: false });
  });
  afterEach(() => cleanup());

  it("shows what is still open and wires the buttons", async () => {
    const onCreateBot = vi.fn();
    const onOpenAi = vi.fn();
    render(
      <GettingStartedCard
        profiles={[profile("default", false, true)]}
        onCreateBot={onCreateBot}
        onOpenAiProviders={onOpenAi}
        onOpenAccount={() => undefined}
      />
    );
    expect(await screen.findByText("KI verbinden")).toBeInTheDocument();
    expect(screen.getByText(/0 von 4/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Verbinden/ }));
    fireEvent.click(screen.getByRole("button", { name: /Anlegen/ }));
    expect(onOpenAi).toHaveBeenCalled();
    expect(onCreateBot).toHaveBeenCalled();
  });

  it("can be hidden for good, and disappears once every required step is done", async () => {
    const { container, rerender } = render(
      <GettingStartedCard profiles={[profile("default", true, true)]} onCreateBot={() => undefined} onOpenAiProviders={() => undefined} onOpenAccount={() => undefined} />
    );
    await screen.findByText("Ersten Bot anlegen");
    fireEvent.click(screen.getByRole("button", { name: "Erste Schritte ausblenden" }));
    expect(container.textContent).toBe("");
    expect(localStorage.getItem("hermes-pocket.gettingStarted.dismissed")).toBe("1");

    localStorage.clear();
    api.fetchPushStatus.mockResolvedValue({ subscribed: true });
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    rerender(
      <GettingStartedCard key="again" profiles={[profile("default", true, true), profile("mia", true)]} onCreateBot={() => undefined} onOpenAiProviders={() => undefined} onOpenAccount={() => undefined} />
    );
    await waitFor(() => expect(api.fetchPushStatus).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(""));
  });
});
