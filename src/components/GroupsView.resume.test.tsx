import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";

const gateway = vi.hoisted(() => ({ working: false }));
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
      call: async (method: string) => {
        if (method === "groups.capabilities") return { supported: true };
        if (method === "groups.list") return { rooms: [room] };
        if (method === "groups.state") {
          return { room, latest_seq: 0, activities: [], driver_running: gateway.working, driver_status: {
            working: gateway.working,
            member_activity: gateway.working ? [{ member_id: "mika", profile: "mika", status: "running", tool: "web_search" }] : [],
          } };
        }
        return { events: [], cursor: 0, latest_seq: 0 };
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
