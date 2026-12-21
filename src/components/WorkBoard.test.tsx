import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { WorkBoard } from "./WorkBoard";
import type { HermesProfile } from "../../shared/types";
it("opens the linked session and clears it on a confirmed reassignment", () => {
  const assign = vi.fn(),
    openBot = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  localStorage.setItem(
    "hp.option.board",
    JSON.stringify([
      {
        id: "item",
        bot: "alpha",
        title: "Report",
        session: "s1",
        stage: 2,
        result: "draft",
        history: [],
      },
    ]),
  );
  render(
    <WorkBoard
      profiles={[{ name: "alpha" }, { name: "beta" }] as HermesProfile[]}
      assign={assign}
      openBot={openBot}
    />,
  );
  fireEvent.click(screen.getByText("Zum Aufgabenchat"));
  expect(openBot).toHaveBeenCalledWith("alpha", "s1");
  fireEvent.change(screen.getByLabelText(/Aufgabe neu zuweisen/), {
    target: { value: "beta" },
  });
  expect(screen.queryByText("Zum Aufgabenchat")).toBeNull();
  expect(screen.getByText("beta · Report")).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
  confirm.mockRestore();
  cleanup();
  localStorage.clear();
});
it("plans locally, prepares only a draft and hides removed profiles", () => {
  localStorage.clear();
  const assign = vi.fn();
  const view = render(
    <WorkBoard
      profiles={[{ name: "alpha" } as HermesProfile]}
      assign={assign}
    />,
  );
  fireEvent.change(screen.getByLabelText("Neue Aufgabe"), {
    target: { value: "Report" },
  });
  fireEvent.click(screen.getByText("Planen"));
  expect(assign).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Als Chatentwurf"));
  expect(assign).toHaveBeenCalledWith("alpha", "Report", expect.any(String));
  view.rerender(<WorkBoard profiles={[]} assign={assign} />);
  expect(screen.queryByText(/Report/)).toBeNull();
  cleanup();
  localStorage.clear();
});
