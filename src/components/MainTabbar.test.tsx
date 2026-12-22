import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MainTabbar } from "./MainTabbar";

afterEach(cleanup);

function setup(props: Partial<Parameters<typeof MainTabbar>[0]> = {}) {
  const calls: string[] = [];
  render(
    <MainTabbar
      tab="bots" unreadBots={0} unreadFeed={0} unreadGroups={0}
      onLeaveChat={() => calls.push("leave")} onSelect={(t) => calls.push(t)} {...props}
    />,
  );
  return calls;
}

it("closes the open chat before it goes to another page, or back to the list", () => {
  const calls = setup({ inChat: true });
  expect(screen.getByRole("navigation", { name: "Hauptnavigation" }).className).toContain("in-chat");
  fireEvent.click(screen.getByRole("button", { name: "Feed" }));
  fireEvent.click(screen.getByRole("button", { name: "Bots" }));
  expect(calls).toEqual(["leave", "feed", "leave", "bots"]);
  // the gap between two buttons does nothing
  fireEvent.click(screen.getByRole("navigation"));
  expect(calls).toHaveLength(4);
});

it("leaves chats alone on the main pages and says what is new", () => {
  const onLeaveChat = vi.fn();
  const calls = setup({ onLeaveChat, unreadBots: 1, unreadGroups: 120 });
  expect(screen.getByRole("button", { name: "Bots (1 ungelesene Nachricht)" }).getAttribute("aria-current")).toBe("page");
  fireEvent.click(screen.getByRole("button", { name: "Gruppen (120 mit neuen Nachrichten)" }));
  expect(calls).toEqual(["groups"]);
  expect(onLeaveChat).not.toHaveBeenCalled();
});
