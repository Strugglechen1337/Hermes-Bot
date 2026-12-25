import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";

const gateway = vi.hoisted(() => ({ working: false, events: [] as unknown[], sent: [] as { payload: { text: string } }[] }));
vi.mock("../lib/hermesWs", async (original) => {
  const room = {
    room_id: "r1", name: "Reiseplanung", authority_gateway_id: "g", authority_epoch: 1, revision: 1, status: "active",
    members: [{ member_id: "nova", profile: "nova" }, { member_id: "mika", profile: "mika" }], context: {},
  };
  return {
    ...(await original<object>()),
    hermesWs: {
      onEvent: () => () => {},
      onStateChange: () => () => {},
      getState: () => "connected",
      call: async (method: string, params?: unknown) => {
        if (method === "groups.send") gateway.sent.push(params as never);
        if (method === "groups.capabilities") return { supported: true };
        if (method === "groups.list") return { rooms: [room] };
        if (method === "groups.state") {
          return { room, latest_seq: gateway.events.length, activities: [], driver_running: gateway.working, driver_status: {
            working: gateway.working,
            member_activity: gateway.working ? [{ member_id: "mika", profile: "mika", status: "running", tool: "web_search" }] : [],
          } };
        }
        return { events: gateway.events, cursor: gateway.events.length, latest_seq: gateway.events.length };
      },
    },
  };
});
import { setWantedImage, takeResumePoint, watchResumePoint } from "../lib/resumePoint";
import { GroupsView } from "./GroupsView";

const profiles = [{ name: "nova", display_name: "Nova" }, { name: "mika", display_name: "Mika" }] as unknown as HermesProfile[];
const room = () => render(<GroupsView profiles={profiles} avatars={{}} wsState="connected" selectedRoomId="r1" onSelectRoom={() => {}} />);
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 50)); });
/** The phone is locked and the app thrown out of memory: what does the next start find? */
const restart = () => {
  const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  seen.mockRestore();
  return takeResumePoint();
};

let stop = () => {};
beforeEach(() => {
  gateway.working = false;
  gateway.events = [];
  gateway.sent = [];
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  stop = watchResumePoint();
});
afterEach(() => {
  stop();
  cleanup();
  setWantedImage(null);
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("opens the picture window again above the group's settings", async () => {
  localStorage.setItem("hermes-pocket.resume", JSON.stringify({ image: "group:r1", at: Date.now() }));
  expect(takeResumePoint()?.image).toBe("group:r1");
  room();
  await settle();
  const windows = [...document.querySelectorAll(".sheet-backdrop")].map((el) => el.querySelector("h2")?.textContent);
  expect(windows).toEqual(["Gruppen-Einstellungen", "Gruppenbild erzeugen"]);
  expect(screen.getByLabelText("Gruppenname / Thema")).toHaveValue("Reiseplanung");
});

it("opens the picture window of the open group when its notification is tapped", async () => {
  room();
  await settle();
  expect(screen.queryByText("Gruppenbild erzeugen")).toBeNull();
  await act(async () => setWantedImage("group:r1"));
  expect(screen.getByText("Gruppenbild erzeugen")).toBeTruthy();
});

it("is found again after a restart only while its bots are working", async () => {
  const first = room();
  await settle();
  expect(document.querySelector(".sheet-backdrop")).toBeNull();
  expect(restart()).toBeNull();
  first.unmount();
  gateway.working = true;
  room();
  await settle();
  expect(screen.getByText("Mika sucht im Web…")).toBeTruthy();
  expect(restart()).toMatchObject({ room: "r1" });
});

it("shows a bot's question for a login in the group and tells that bot when it is saved", async () => {
  const event = (seq: number, kind: string, actor: object, text: string) => ({ event_id: `e${seq}`, seq, kind, actor, payload: { text }, created_at: Date.now() / 1000 - 60 + seq });
  gateway.events = [
    event(1, "message.user", { kind: "user", id: "u" }, "Schaut ins Cockpit"),
    event(2, "message.member", { kind: "member", id: "mika", profile: "mika", display_name: "Mika" }, "Mir fehlt die PIN.\n[SECRET_REQUEST: COCKPIT_PIN | PIN für das Cockpit]"),
  ];
  const save = vi.fn(async () => new Response(JSON.stringify({ ok: true, key: "COCKPIT_PIN" }), { status: 200, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => (String(input).includes("/api/pocket/secret") ? save() : new Response("{}", { status: 404 }))));
  room();
  await waitFor(() => expect(screen.getByText("Mika braucht Zugang")).toBeTruthy());
  fireEvent.change(screen.getByLabelText("PIN für das Cockpit"), { target: { value: "0000" } });
  fireEvent.click(screen.getByRole("button", { name: "Sicher übergeben" }));
  await waitFor(() => expect(gateway.sent).toHaveLength(1));
  expect(save).toHaveBeenCalledTimes(1);
  expect(gateway.sent[0].payload.text).toMatch(/^@mika 🔒 Gespeichert: `COCKPIT_PIN`/);
  expect(screen.queryByText("Mika braucht Zugang")).toBeNull();
});

it("hands over a bot's browser in the group and tells that bot when the user is done", async () => {
  const event = (seq: number, kind: string, actor: object, text: string) => ({ event_id: `h${seq}`, seq, kind, actor, payload: { text }, created_at: Date.now() / 1000 - 60 + seq });
  gateway.events = [
    event(1, "message.user", { kind: "user", id: "u" }, "Such einen Termin"),
    event(2, "message.member", { kind: "member", id: "mika", profile: "mika", display_name: "Mika" }, "Hier ist ein Robotertest.\n[BROWSER_HELP: Bitte den Test lösen]"),
  ];
  gateway.sent.length = 0;
  room();
  await waitFor(() => expect(screen.getByText("Mika braucht dich im Browser")).toBeTruthy());
  expect(screen.queryByText("Mika braucht Zugang")).toBeNull();
  expect(document.body.textContent).not.toContain("BROWSER_HELP");
  fireEvent.click(screen.getByRole("button", { name: "Ist schon erledigt" }));
  await waitFor(() => expect(gateway.sent).toHaveLength(1));
  expect(gateway.sent[0].payload.text).toMatch(/^@mika Ich bin im Browser fertig/);
  expect(screen.queryByText("Mika braucht dich im Browser")).toBeNull();
});
