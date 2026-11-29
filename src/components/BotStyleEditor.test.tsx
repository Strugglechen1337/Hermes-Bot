import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  fetchBotStyle: vi.fn(),
  saveBotStyle: vi.fn(),
  saveStyleForAllBots: vi.fn(),
}));
vi.mock("../lib/hermesApi", () => api);

import { BotStyleEditor } from "./BotStyleEditor";

describe("BotStyleEditor", () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    api.fetchBotStyle.mockResolvedValue({ tone: "standard", length: "normal", emoji: "auto", custom: "" });
    api.saveBotStyle.mockResolvedValue(undefined);
    api.saveStyleForAllBots.mockResolvedValue({ changed: ["a", "b"], skipped: ["c"] });
  });
  afterEach(() => cleanup());

  it("saves the chosen tone, length and emojis for this bot and reloads the SOUL text", async () => {
    const onSoulChanged = vi.fn();
    render(<BotStyleEditor profile="mia" onSoulChanged={onSoulChanged} />);
    fireEvent.click(await screen.findByRole("button", { name: /Wie dieser Bot schreibt/ }));
    fireEvent.click(screen.getByRole("button", { name: "Herzlich" }));
    fireEvent.click(screen.getByRole("button", { name: "Kurz" }));
    fireEvent.click(screen.getByRole("button", { name: "Wenige" }));
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() =>
      expect(api.saveBotStyle).toHaveBeenCalledWith("mia", { tone: "herzlich", length: "kurz", emoji: "wenige", custom: "" })
    );
    expect(await screen.findByText(/Neue Chats nutzen den Stil/)).toBeInTheDocument();
    expect(onSoulChanged).toHaveBeenCalled();
  });

  it("offers a free text for the own style and can apply the style to all bots", async () => {
    render(<BotStyleEditor profile="mia" />);
    fireEvent.click(await screen.findByRole("button", { name: /Wie dieser Bot schreibt/ }));
    fireEvent.click(screen.getByRole("button", { name: "Eigener Stil" }));
    fireEvent.change(screen.getByLabelText("Eigener Stil"), { target: { value: "wie ein trockener Butler" } });
    fireEvent.click(screen.getByRole("button", { name: "Für alle Bots übernehmen" }));
    await waitFor(() =>
      expect(api.saveStyleForAllBots).toHaveBeenCalledWith({
        tone: "eigen",
        length: "normal",
        emoji: "auto",
        custom: "wie ein trockener Butler",
      })
    );
    expect(await screen.findByText(/Für 2 Bots übernommen, 1 ohne Persönlichkeitsdatei übersprungen/)).toBeInTheDocument();
  });

  it("hides itself when the bot has no personality file", async () => {
    api.fetchBotStyle.mockRejectedValue(new Error("not found"));
    const { container } = render(<BotStyleEditor profile="leer" />);
    await waitFor(() => expect(api.fetchBotStyle).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(""));
  });
});
