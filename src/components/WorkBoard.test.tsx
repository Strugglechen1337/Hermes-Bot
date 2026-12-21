import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { WorkBoard } from "./WorkBoard";
import type { HermesProfile } from "../../shared/types";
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
