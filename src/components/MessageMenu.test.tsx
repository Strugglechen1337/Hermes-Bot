import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActionTiles, ReactionBar, plainPreview } from "./MessageMenu";

describe("message menu", () => {
  it("shows message text without markdown markers", () => {
    expect(
      plainPreview("**Dem Server geht's gut** ✅\n- **Gestern bis 16 Uhr:** meistens **6–10 %**\n## Titel\n[Link](https://x.de) `code` _kursiv_")
    ).toBe("Dem Server geht's gut ✅ Gestern bis 16 Uhr: meistens 6–10 % Titel Link code kursiv");
    expect(plainPreview("Preis 5 * 3 = 15 [DEAL_CARD:abc]")).toBe("Preis 5 * 3 = 15");
  });

  it("opens more emojis behind + and reports whether an emoji was already set", () => {
    const onPick = vi.fn();
    render(<ReactionBar active={["👍"]} onPick={onPick} />);
    expect(screen.queryByLabelText("Mit 👎 reagieren")).toBeNull();
    fireEvent.click(screen.getByLabelText("Mehr Emojis"));
    fireEvent.click(screen.getByLabelText("Mit 👎 reagieren"));
    expect(onPick).toHaveBeenLastCalledWith("👎", false);
    fireEvent.click(screen.getByLabelText("Mit 👍 reagieren"));
    expect(onPick).toHaveBeenLastCalledWith("👍", true);
  });

  it("renders one tile per action", () => {
    const onClick = vi.fn();
    render(<ActionTiles actions={[{ key: "a", icon: null, label: "Kopieren", onClick }, { key: "b", icon: null, label: "Teilen", onClick }]} />);
    fireEvent.click(screen.getByText("Teilen"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(".msg-action-tile")).toHaveLength(2);
  });
});
