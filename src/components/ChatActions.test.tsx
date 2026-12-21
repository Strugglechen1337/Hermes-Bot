import { it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { ChatActions } from "./ChatActions";

afterEach(cleanup);
const props = () => {
  const action = (key: string) => ({
    key,
    label: key,
    icon: null,
    run: vi.fn(),
  });
  return {
    send: [action("photo"), action("secret")],
    chat: [
      action("history"),
      action("reload"),
      action("new"),
      action("handover"),
    ],
    bot: [action("model"), action("settings"), action("routines")],
    close: vi.fn(),
    onMention: vi.fn(),
    teammates: [{ name: "alpha", label: "Alpha" }],
  };
};
it("isolates attachments from chat commands", () => {
  const data = props();
  render(<ChatActions {...data} mode="attach" />);
  expect(screen.queryByText("new")).toBeNull();
  fireEvent.click(screen.getByText("photo"));
  expect(data.close).toHaveBeenCalledOnce();
  expect(data.send[0].run).toHaveBeenCalledOnce();
});
it("keeps handover available and exposes reload under more options", () => {
  const data = props();
  render(<ChatActions {...data} mode="all" />);
  expect(screen.queryByText("photo")).toBeNull();
  expect(screen.getByText("handover")).toBeVisible();
  expect(screen.getByText("reload")).not.toBeVisible();
  fireEvent.click(screen.getByText("Weitere Optionen"));
  fireEvent.click(screen.getByText("reload"));
  expect(data.chat[1].run).toHaveBeenCalledOnce();
  expect(data.close).toHaveBeenCalledOnce();
});
it("does not offer teammates when none are eligible", () => {
  render(<ChatActions {...props()} mode="all" teammates={[]} />);
  expect(screen.queryByText("Anderen Bot fragen")).toBeNull();
});
