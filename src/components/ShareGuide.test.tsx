import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ShareGuide } from "./ShareGuide";

it("names the bots and copies address and key without showing the key", async () => {
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  const { container } = render(<ShareGuide token="abc123" bots={["Koch", "Nova"]} />);
  expect(container.textContent).toContain("Koch, Nova");
  expect(container.textContent).not.toContain("abc123");
  fireEvent.click(screen.getByText("Adresse kopieren"));
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/api/pocket/share`);
  await screen.findByText("Kopiert");
  fireEvent.click(screen.getByText("Schlüssel kopieren"));
  expect(writeText).toHaveBeenCalledWith("Bearer abc123");
  vi.unstubAllGlobals();
});
