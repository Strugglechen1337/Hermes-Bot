import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OfflineQueueStack } from "./ChatLiveStatusBar";

afterEach(cleanup);

it("offers to delete a waiting message, but not one that is already on its way", () => {
  const item = (id: string, text: string) => ({ id, text, createdAt: 1, session: "g1" });
  render(
    <OfflineQueueStack
      items={[item("a", "Wartet noch"), item("b", "Schon unterwegs")]}
      onTheWay={new Set(["b"])}
      connected busy="" session="g1" volatile={false} onRetry={vi.fn()} onRemove={vi.fn()}
    />
  );
  expect(screen.getByText("Schon unterwegs")).toBeTruthy();
  const buttons = screen.getAllByRole("button", { name: "Löschen" });
  expect(buttons).toHaveLength(1);
  expect(buttons[0].closest(".queued-msg")?.textContent).toContain("Wartet noch");
});
