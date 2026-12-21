// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ForwardToBotSheet } from "./ForwardToBotSheet";
import { QuickPromptEditorSheet } from "./QuickPromptEditorSheet";

afterEach(() => cleanup());

describe("QuickPromptEditorSheet", () => {
  it("saves a trimmed quick action, clears the form and closes", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(
      <QuickPromptEditorSheet open botLabel="Termine" prompts={[]} onAdd={onAdd} onRemove={vi.fn()} onClose={onClose} />
    );
    const save = screen.getByRole("button", { name: "Schnell-Aktion speichern" });
    expect(save).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("Button-Titel (kurz)"), { target: { value: "  Tagesplan " } });
    fireEvent.change(screen.getByLabelText("Nachricht an Termine"), { target: { value: " Was steht heute an? " } });
    fireEvent.click(save);
    expect(onAdd).toHaveBeenCalledWith({ label: "Tagesplan", prompt: "Was steht heute an?" });
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>("Button-Titel (kurz)").value).toBe("");
  });

  it("removes an existing quick action by index", () => {
    const onRemove = vi.fn();
    render(
      <QuickPromptEditorSheet
        open
        botLabel="Termine"
        prompts={[{ label: "A", prompt: "a" }, { label: "B", prompt: "b" }]}
        onAdd={vi.fn()}
        onRemove={onRemove}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "B entfernen" }));
    expect(onRemove).toHaveBeenCalledWith(1);
  });
});

describe("ForwardToBotSheet", () => {
  it("hands the text to the picked bot and closes", () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(
      <ForwardToBotSheet
        text={"Weitergeleitet von Fakten:\n\nRegen ab 14 Uhr"}
        teammates={[{ name: "kalender", label: "Termine" }, { name: "garten", label: "Pflanzen" }]}
        onPick={onPick}
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Pflanzen" }));
    expect(onPick).toHaveBeenCalledWith("garten", "Weitergeleitet von Fakten:\n\nRegen ab 14 Uhr");
    expect(onClose).toHaveBeenCalled();
  });

  it("stays closed without a text", () => {
    render(<ForwardToBotSheet text={null} teammates={[{ name: "x", label: "X" }]} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByText("An Bot weiterleiten")).toBeNull();
  });
});
