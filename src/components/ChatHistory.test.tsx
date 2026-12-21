import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { archiveKey, ChatHistory } from "./ChatHistory";

const props = {
  scope: archiveKey("a", "nova"),
  sessions: [{id:"main",title:"Bot Chat"}, {id:"old", title:"Urlaub", preview:"Insel"}],
  activeId: "main", canonicalTitle: "Bot Chat", onOpen: vi.fn(), onDelete: vi.fn(),
};
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });
it("archives IDs only and restores without deleting or renaming", () => {
  const view = render(<ChatHistory {...props}/>);
  fireEvent.click(screen.getByLabelText("Aktionen für Urlaub"));
  fireEvent.click(screen.getByText("Lokal archivieren"));
  expect(screen.queryByText("Urlaub")).toBeNull();
  expect(localStorage.getItem(props.scope)).toBe('["old"]');
  view.unmount();
  render(<ChatHistory {...props}/>);
  fireEvent.click(screen.getByText("Archiv (1)"));
  fireEvent.click(screen.getByLabelText("Aktionen für Urlaub"));
  fireEvent.click(screen.getByText("Wiederherstellen"));
  expect(screen.getByText("Urlaub")).toBeVisible();
  expect(localStorage.getItem(props.scope)).toBeNull();
  expect(props.onDelete).not.toHaveBeenCalled();
});
it("keeps account and bot scopes separate and excludes private chats", () => {
  expect(archiveKey("a","nova",true)).toBe("");
  expect(archiveKey(undefined,"nova")).toBe("");
  expect(archiveKey("b","nova")).not.toBe(props.scope);
  expect(archiveKey("a","atlas")).not.toBe(props.scope);
  render(<ChatHistory {...props} scope=""/>);
  fireEvent.click(screen.getByLabelText("Aktionen für Urlaub"));
  expect(screen.queryByText("Lokal archivieren")).toBeNull();
});
it("finds previews and protects the open main chat", () => {
  render(<ChatHistory {...props}/>);
  fireEvent.click(screen.getByLabelText("Aktionen für Hauptchat"));
  expect(screen.queryByText("Lokal archivieren")).toBeNull();
  fireEvent.change(screen.getByLabelText("Chats filtern"), {target:{value:"INSEL"}});
  expect(screen.queryByText("Hauptchat")).toBeNull();
  fireEvent.click(screen.getByText("Urlaub"));
  expect(props.onOpen).toHaveBeenCalledWith(props.sessions[1]);
});
