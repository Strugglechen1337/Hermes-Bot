import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { imageProgress } from "../lib/imageGen";
import { adoptImageJob } from "../lib/imageJobs";
import { ImageGenSheet } from "./ImageGenSheet";

/** The server as the app sees it: it goes on painting, whatever happens to the phone. */
const server = {
  online: true,
  status: "running" as "running" | "done" | "error",
  ready: [] as number[],
  refuse: null as string | null,
  posts: [] as { id: string; style: string; subject: string; owner?: string; name?: string }[],
  asked: 0,
  /** A notification will follow when nobody is looking. */
  notify: false,
  /** The jobs about which no notification is wanted any more. */
  muted: [] as (string | null)[],
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let visibility: DocumentVisibilityState = "visible";
const lock = () => act(async () => {
  visibility = "hidden";
  server.online = false;
  document.dispatchEvent(new Event("visibilitychange"));
});
const unlock = () => act(async () => {
  visibility = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const pictures = () => [...document.querySelectorAll(".imggen-tile")].map((el) => el.querySelector("img")?.getAttribute("src")?.slice(-2) ?? "wartet");
const percent = () => Number(screen.getByRole("progressbar").getAttribute("aria-valuenow"));
const start = () => fireEvent.click(screen.getByRole("button", { name: "Bilder erzeugen" }));
const sheet = (props: Partial<React.ComponentProps<typeof ImageGenSheet>> = {}) => (
  <ImageGenSheet open owner="avatar:nova" ownerName="Nova" kind="avatar" title="Profilbild erzeugen" onPick={vi.fn()} onClose={vi.fn()} {...props} />
);

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(server, { online: true, status: "running", ready: [], refuse: null, posts: [], asked: 0, notify: false, muted: [] });
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") server.posts.push(JSON.parse(String(init.body)));
    if (!server.online) throw new TypeError("Load failed");
    if (init?.method === "POST") return server.refuse ? json({ detail: server.refuse }, 429) : json({ ok: true });
    const job = new URL(String(input), "http://x").searchParams.get("job");
    if (init?.method === "DELETE") return server.muted.push(job), json({ ok: true });
    if (!job) return new Response("bild");
    server.asked += 1;
    if (!server.posts.some((p) => p.id === job)) return json({ error: "not_found" }, 404);
    return json({ ok: true, status: server.status, images: server.ready.map((i) => `${job}-${i}`), notify: server.notify });
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("ImageGenSheet", () => {
  it("shows a moving bar and every picture in its place as soon as it is done", async () => {
    render(sheet());
    expect(screen.queryByRole("progressbar")).toBeNull();
    start();
    await pass(3000);
    expect(pictures()).toEqual(["wartet", "wartet", "wartet"]);
    expect(screen.getByText(/Jedes Bild erscheint, sobald es fertig ist\./)).toBeTruthy();
    const early = percent();
    await pass(12_000);
    const later = percent();
    expect(later).toBeGreaterThan(early);
    server.ready = [1];
    await pass(3000);
    expect(pictures()).toEqual(["wartet", "-1", "wartet"]);
    expect(screen.getByText("1 von 3 fertig")).toBeTruthy();
    expect(percent()).toBeGreaterThan(later);
    // One picture was refused: only the others are left in the end.
    server.ready = [0, 1];
    server.status = "done";
    await pass(3000);
    expect(pictures()).toEqual(["-0", "-1"]);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Neue Vorschläge" })).toBeTruthy();
  });

  it("offers an own style that needs a description and sends just that", async () => {
    render(sheet());
    fireEvent.click(screen.getByRole("button", { name: "Eigener" }));
    const go = screen.getByRole("button", { name: "Bilder erzeugen" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Beschreibe dein Bild"), { target: { value: "Roboter mit Kochmütze" } });
    expect(go.disabled).toBe(false);
    start();
    await pass(100);
    expect(server.posts[0]).toMatchObject({ style: "own", subject: "Roboter mit Kochmütze" });
  });

  it("lets a picture be taken while the others are still being made, and starts afresh next time", async () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(sheet({ onPick, onClose }));
    start();
    server.ready = [2];
    await pass(3000);
    fireEvent.click(screen.getByRole("button", { name: "Dieses Bild übernehmen" }));
    await pass(50);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    // The choice is made: no notification when the others are done.
    expect(server.muted).toEqual([server.posts[0].id]);
    rerender(sheet({ open: false }));
    rerender(sheet({ onPick }));
    await pass(50);
    expect(pictures()).toEqual([]);

    start();
    server.status = "done";
    await pass(50);
    fireEvent.click(screen.getByRole("button", { name: "Dieses Bild übernehmen" }));
    await pass(50);
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(server.muted).toHaveLength(1);
  });

  it("can be closed while the pictures are being made and goes on when it is opened again", async () => {
    const onClose = vi.fn();
    const { rerender } = render(sheet({ onClose }));
    start();
    await pass(6000);
    const before = percent();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(sheet({ onClose, open: false }));
    await pass(5000);
    server.ready = [0];
    rerender(sheet({ onClose }));
    await pass(600);
    expect(percent()).toBeGreaterThan(before);
    expect(pictures()).toEqual(["-0", "wartet", "wartet"]);
    expect(server.posts).toHaveLength(1);
  });

  it("goes on by itself when the phone was locked meanwhile", async () => {
    render(sheet());
    start();
    await pass(6000);
    const before = percent();
    await lock();
    // Not even once more: the server would take that for someone looking at the pictures.
    const requests = vi.mocked(fetch).mock.calls.length;
    await pass(30_000);
    expect(vi.mocked(fetch).mock.calls.length).toBe(requests);
    // Unlocked, but the connection is not back yet.
    await unlock();
    await pass(100);
    expect(screen.queryByText("Load failed")).toBeNull();
    expect(percent()).toBeGreaterThan(before);
    await pass(5000);
    expect(screen.getByText("Warte auf Verbindung…")).toBeTruthy();
    server.online = true;
    server.ready = [0, 1, 2];
    server.status = "done";
    await act(async () => void window.dispatchEvent(new Event("online")));
    await pass(50);
    expect(pictures()).toEqual(["-0", "-1", "-2"]);
    expect(server.posts).toHaveLength(1);
  });

  it("shows running and finished pictures again after the app was thrown out of memory", async () => {
    const first = render(sheet({ defaultSubject: "" }));
    fireEvent.click(screen.getByRole("button", { name: "Anime" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "rote Haare" } });
    start();
    await pass(12_000);
    const before = percent();
    first.unmount();
    await pass(8000);
    const second = render(sheet({ defaultSubject: "" }));
    await pass(600);
    expect(percent()).toBeGreaterThan(before);
    expect(screen.getByRole("textbox")).toHaveValue("rote Haare");
    expect(screen.getByRole("button", { name: "Anime" }).className).toContain("primary");
    server.ready = [0, 1, 2];
    server.status = "done";
    await pass(3000);
    expect(pictures()).toEqual(["-0", "-1", "-2"]);
    second.unmount();
    const asked = server.asked;
    render(sheet());
    expect(pictures()).toEqual(["-0", "-1", "-2"]);
    await pass(5000);
    expect(server.asked).toBe(asked);
    expect(server.posts).toHaveLength(1);
    cleanup();
    // Another bot has its own pictures.
    render(sheet({ owner: "avatar:mika" }));
    expect(pictures()).toEqual([]);
  });

  it("repeats a request that got lost under the same id", async () => {
    render(sheet());
    server.online = false;
    start();
    await pass(100);
    expect(screen.getByRole("progressbar")).toBeTruthy();
    server.online = true;
    server.ready = [0];
    await pass(3000);
    expect(pictures()).toEqual(["-0", "wartet", "wartet"]);
    expect(server.posts).toHaveLength(2);
    expect(server.posts[1].id).toBe(server.posts[0].id);
    expect(server.posts[0].id).toMatch(/^[0-9a-f]{16}$/);
  });

  it("says so when the server refuses or no longer knows the pictures", async () => {
    server.refuse = "Es läuft schon eine Bild-Erzeugung. Bitte kurz warten.";
    const first = render(sheet());
    start();
    await pass(50);
    expect(screen.getByText(server.refuse)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bilder erzeugen" })).toBeTruthy();
    first.unmount();

    server.refuse = null;
    const second = render(sheet());
    expect(screen.queryByRole("progressbar")).toBeNull();
    start();
    await pass(50);
    second.unmount();
    server.posts = []; // the server was started anew before a picture was finished
    render(sheet());
    await pass(50);
    expect(screen.getByText("Diese Bilder sind nicht mehr da. Bitte noch einmal erzeugen.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bilder erzeugen" })).toBeTruthy();
  });

  it("keeps what was typed for a private bot off the device", async () => {
    const first = render(sheet({ discreet: true }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "geheimer Wunsch" } });
    start();
    await pass(50);
    expect(server.posts[0].subject).toBe("geheimer Wunsch");
    // Without these two no notification can be sent.
    expect(server.posts[0]).not.toHaveProperty("owner");
    expect(server.posts[0]).not.toHaveProperty("name");
    expect(JSON.stringify({ ...localStorage })).not.toContain("geheimer Wunsch");
    first.unmount();
    render(sheet({ discreet: true }));
    await pass(50);
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });

  it("promises a notification only when one will come, and takes it away once the pictures are on screen", async () => {
    const promise = () => screen.queryByText(/bekommst du eine Mitteilung/) !== null;
    render(sheet());
    server.notify = true;
    start();
    await pass(50);
    expect(server.posts[0]).toMatchObject({ owner: "avatar:nova", name: "Nova" });
    // This device does not show any.
    expect(promise()).toBe(false);
    cleanup();

    const shown = ["avatar:nova", "avatar:mika"].map((owner) => ({ tag: `hermes-images-${owner}`, close: vi.fn() }));
    const getNotifications = async ({ tag }: { tag: string }) => shown.filter((n) => n.tag === tag);
    vi.stubGlobal("PushManager", {});
    vi.stubGlobal("Notification", { permission: "granted" });
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { serviceWorker: { getRegistration: async () => ({ getNotifications }) } }));
    render(sheet());
    expect(promise()).toBe(true);
    await pass(3000);
    expect(promise()).toBe(true);
    // Switched off on the server meanwhile.
    server.notify = false;
    await pass(3000);
    expect(promise()).toBe(false);
    expect(shown[0].close).not.toHaveBeenCalled();
    server.ready = [0, 1, 2];
    server.status = "done";
    await pass(3000);
    expect(shown[0].close).toHaveBeenCalled();
    expect(shown[1].close).not.toHaveBeenCalled();
  });

  it("shows the pictures of a tapped notification, also when another device asked for them", async () => {
    render(sheet({ defaultSubject: "Nova" }));
    start();
    await pass(50);
    const other = "f".repeat(16);
    server.posts.push({ id: other, style: "fantasy", subject: "" });
    server.ready = [0, 2];
    server.status = "done";
    act(() => adoptImageJob("avatar:mika", "e".repeat(16), "anime"));
    act(() => adoptImageJob("avatar:nova", other, "fantasy"));
    await pass(50);
    const sources = [...document.querySelectorAll(".imggen-tile img")].map((el) => el.getAttribute("src"));
    expect(sources).toEqual([0, 2].map((i) => expect.stringContaining(`${other}-${i}`)));
    expect(screen.getByRole("button", { name: "Fantasy" }).className).toContain("primary");
    expect(screen.getByRole("textbox")).toHaveValue("Nova");
    // The same notification again changes nothing.
    const requests = vi.mocked(fetch).mock.calls.length;
    act(() => adoptImageJob("avatar:nova", other, "fantasy"));
    await pass(5000);
    expect(vi.mocked(fetch).mock.calls.length).toBe(requests);
  });

  it("loads a picture again when its download was cut off", async () => {
    server.ready = [0];
    render(sheet());
    start();
    await pass(50);
    const broken = document.querySelector(".imggen-tile img")!;
    fireEvent.error(broken);
    await pass(2100);
    const again = document.querySelector(".imggen-tile img")!;
    expect(again).not.toBe(broken);
    expect(again.className).toBe("");
    fireEvent.load(again);
    expect(again.className).toBe("loaded");
  });
});

it("moves the bar on, never back and never to the end by time alone", () => {
  const steps = [0, 5, 20, 40, 90, 600].map((s) => imageProgress(s * 1000, 0, 3));
  expect(steps[0]).toBe(0);
  for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
  expect(steps.at(-1)).toBeLessThan(0.93);
  expect(imageProgress(36_000, 1, 3)).toBeGreaterThan(imageProgress(36_000, 0, 3));
  expect(imageProgress(36_000, 3, 3)).toBeCloseTo(0.97);
});
