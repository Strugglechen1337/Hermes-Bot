import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { WorkBoard } from "./WorkBoard";
import type { HermesProfile } from "../../shared/types";

it("renders friendly bot labels, opens the linked session, and clears it on a ConfirmSheet reassignment", () => {
  const assign = vi.fn(),
    openBot = vi.fn();
  localStorage.setItem(
    "hp.option.board",
    JSON.stringify([
      {
        id: "item",
        bot: "alpha-helper",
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
      profiles={[
        { name: "alpha-helper", display_name: "Alpha" },
        { name: "beta-helper", display_name: "Beta" },
      ] as HermesProfile[]}
      assign={assign}
      openBot={openBot}
    />,
  );
  expect(screen.getByText("Alpha · Report")).toBeTruthy();
  fireEvent.click(screen.getByText("Zum Aufgabenchat"));
  expect(openBot).toHaveBeenCalledWith("alpha-helper", "s1");

  fireEvent.change(screen.getByLabelText(/Aufgabe neu zuweisen/), {
    target: { value: "beta-helper" },
  });
  // Before ConfirmSheet confirmation, reassignment has not happened yet
  expect(screen.getByText("An Beta übergeben?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Neu zuweisen" }));

  expect(screen.queryByText("Zum Aufgabenchat")).toBeNull();
  expect(screen.getByText("Beta · Report")).toBeTruthy();
  expect(assign).not.toHaveBeenCalled();
  cleanup();
  localStorage.clear();
});

it("plans locally, prepares only a draft and hides removed profiles", () => {
  localStorage.clear();
  const assign = vi.fn();
  const view = render(
    <WorkBoard
      profiles={[{ name: "alpha", display_name: "Alpha" } as HermesProfile]}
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
