import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";
import type { FeedItemDto } from "../lib/hermesApi";
import { FeedView } from "./FeedView";

const api = vi.hoisted(() => ({
  fetchFeed: vi.fn(),
  sendFeedVerdict: vi.fn(),
  markFeedSeen: vi.fn(),
  addFeedPreference: vi.fn(),
  removeFeedPreference: vi.fn(),
  triggerFeedRefresh: vi.fn(),
}));
vi.mock("../lib/hermesApi", async (original) => ({ ...(await original<object>()), ...api }));

const card = (id: string, title: string, extra: Partial<FeedItemDto> = {}): FeedItemDto => ({
  id,
  title,
  body: `Text zu ${title}`,
  category: "idea",
  bot: "koch",
  createdAt: Date.now() - Number(id) * 1000,
  ...extra,
});
const profiles = [{ name: "koch", display_name: "Koch" }] as unknown as HermesProfile[];
const answer = (items: FeedItemDto[], preferences: string[] = [], refreshing = false) => ({
  items,
  preferences,
  unreadCount: 0,
  lastVisitedAt: 0,
  refreshing,
  lastRefreshAt: 0,
});

const front = () => document.querySelector<HTMLElement>(".swipe-card.front");
const frontTitle = () => front()?.getAttribute("aria-label");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

/** A finger or mouse movement across the front card. */
function swipe(dx: number, { dy = 0, ms = 400 } = {}) {
  const el = front()!;
  const at = (type: string, x: number, y: number, timeStamp: number) => {
    const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperties(ev, { pointerId: { value: 1 }, pointerType: { value: "touch" }, timeStamp: { value: timeStamp } });
    fireEvent(el, ev);
  };
  at("pointerdown", 200, 300, 1000);
  at("pointermove", 200 + dx / 2, 300 + dy / 2, 1000 + ms / 2);
  at("pointermove", 200 + dx, 300 + dy, 1000 + ms);
  at("pointerup", 200 + dx, 300 + dy, 1000 + ms);
}

async function open(items: FeedItemDto[], preferences: string[] = []) {
  api.fetchFeed.mockResolvedValue(answer(items, preferences));
  const onStart = vi.fn();
  render(<FeedView profiles={profiles} onStartBotWithPrompt={onStart} />);
  await waitFor(() => expect(screen.queryByText("Lade deinen Feed…")).toBeNull());
  return onStart;
}

beforeEach(() => {
  api.sendFeedVerdict.mockResolvedValue([]);
  api.markFeedSeen.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("FeedView", () => {
  it("likes to the right, rejects to the left and shows the next card each time", async () => {
    await open([card("1", "Suppe"), card("2", "Markt"), card("3", "Kino")]);
    expect(screen.getByText("noch 3 Karten")).toBeTruthy();
    swipe(140);
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    swipe(-140);
    await waitFor(() => expect(frontTitle()).toBe("Kino"));
    await waitFor(() => expect(api.sendFeedVerdict.mock.calls).toEqual([["1", "like"], ["2", "less"]]));
    expect(screen.getByText("noch 1 Karte")).toBeTruthy();
  });

  it("does nothing on a short pull or while scrolling, but a quick flick counts", async () => {
    await open([card("1", "Suppe"), card("2", "Markt")]);
    swipe(50);
    swipe(20, { dy: 200 });
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(frontTitle()).toBe("Suppe");
    expect(api.sendFeedVerdict).not.toHaveBeenCalled();
    swipe(60, { ms: 60 });
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    expect(api.sendFeedVerdict).toHaveBeenCalledWith("1", "like");
  });

  it("works with plain clicks and takes the last step back", async () => {
    await open([card("1", "Suppe"), card("2", "Markt")]);
    expect(screen.queryByRole("button", { name: "Rückgängig" })).toBeNull();
    press("Nicht mehr");
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    press("Rückgängig");
    expect(frontTitle()).toBe("Suppe");
    await waitFor(() => expect(api.sendFeedVerdict.mock.calls).toEqual([["1", "less"], ["1", "none"]]));
    expect(screen.queryByRole("button", { name: "Rückgängig" })).toBeNull();
  });

  it("keeps a card that is left in and shows it again under its own entry", async () => {
    await open([card("1", "Suppe")]);
    press("Drin lassen");
    await waitFor(() => expect(screen.getByText("Alles gesehen")).toBeTruthy());
    expect(api.sendFeedVerdict).toHaveBeenCalledWith("1", "keep");
    press("Drin gelassen (1)");
    expect(frontTitle()).toBe("Suppe");
    press("Finde ich gut");
    await waitFor(() => expect(api.sendFeedVerdict).toHaveBeenLastCalledWith("1", "like"));
    press("Alle Karten");
    press("Favoriten (1)");
    expect(screen.getByRole("heading", { name: "Suppe" })).toBeTruthy();
  });

  it("leads back from favourites with the arrow and with a tap on the Feed tab", async () => {
    api.fetchFeed.mockResolvedValue(answer([card("1", "Suppe", { liked: true }), card("2", "Markt")]));
    const view = (homeSignal: number) => (
      <FeedView profiles={profiles} onStartBotWithPrompt={vi.fn()} homeSignal={homeSignal} />
    );
    const { rerender } = render(view(1));
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    expect(screen.queryByRole("button", { name: "Zurück zu allen Karten" })).toBeNull();
    const openFavourites = () => {
      press("Auswahl, Wünsche und Füllen");
      press("Favoriten");
      expect(screen.getByRole("heading", { name: "Suppe" })).toBeTruthy();
    };
    openFavourites();
    press("Zurück zu allen Karten");
    expect(frontTitle()).toBe("Markt");
    openFavourites();
    rerender(view(2));
    expect(frontTitle()).toBe("Markt");
  });

  it("opens on a tap and offers to talk about the card", async () => {
    const onStart = await open([card("1", "Suppe", { actionPrompt: "Koch das", actionLabel: "Rezept holen" })]);
    expect(screen.queryByText("Diskutieren")).toBeNull();
    fireEvent.click(front()!);
    fireEvent.click(within(front()!).getByText("Rezept holen"));
    expect(onStart).toHaveBeenCalledWith("koch", "Koch das");
    fireEvent.click(within(front()!).getByText("Diskutieren"));
    expect(onStart.mock.lastCall?.[1]).toContain("Suppe");
  });

  it("calls it done, not unwanted, when a notice is swiped away", async () => {
    await open([card("1", "Paket kommt", { category: "alert" }), card("2", "Markt")]);
    expect(screen.queryByRole("button", { name: "Nicht mehr" })).toBeNull();
    press("Erledigt");
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    expect(screen.getByRole("button", { name: "Nicht mehr" })).toBeTruthy();
  });

  it("brings the card back when saving fails", async () => {
    await open([card("1", "Suppe"), card("2", "Markt")]);
    api.sendFeedVerdict.mockRejectedValueOnce(new Error("offline"));
    press("Nicht mehr");
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Karte ist wieder da"));
    expect(screen.getByText("noch 2 Karten")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rückgängig" })).toBeNull();
  });

  it("says that the feed could not be loaded instead of calling it finished", async () => {
    api.fetchFeed.mockRejectedValueOnce(new Error("offline"));
    render(<FeedView profiles={profiles} onStartBotWithPrompt={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Feed nicht geladen")).toBeTruthy());
    expect(screen.queryByText("Alles gesehen")).toBeNull();
    api.fetchFeed.mockResolvedValue(answer([card("1", "Suppe")]));
    press("Erneut laden");
    await waitFor(() => expect(frontTitle()).toBe("Suppe"));
  });

  it("saves a swipe although the feed is left at once", async () => {
    api.fetchFeed.mockResolvedValue(answer([card("1", "Suppe"), card("2", "Markt")]));
    const { unmount } = render(<FeedView profiles={profiles} onStartBotWithPrompt={vi.fn()} />);
    await waitFor(() => expect(frontTitle()).toBe("Suppe"));
    swipe(-140);
    unmount();
    await waitFor(() => expect(api.sendFeedVerdict.mock.calls).toEqual([["1", "less"]]));
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(api.sendFeedVerdict).toHaveBeenCalledTimes(1);
  });

  it("saves the next cards although one request hangs, but keeps the order for one card", async () => {
    await open([card("1", "Suppe"), card("2", "Markt"), card("3", "Kino")]);
    let release: (prefs: string[]) => void = () => undefined;
    api.sendFeedVerdict.mockImplementationOnce(() => new Promise((r) => (release = r)));
    press("Nicht mehr");
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    press("Rückgängig");
    expect(frontTitle()).toBe("Suppe");
    press("Finde ich gut");
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    press("Finde ich gut");
    await waitFor(() => expect(api.sendFeedVerdict.mock.calls).toEqual([["1", "less"], ["2", "like"]]));
    await act(async () => release([]));
    await waitFor(() =>
      expect(api.sendFeedVerdict.mock.calls).toEqual([["1", "less"], ["2", "like"], ["1", "none"], ["1", "like"]])
    );
  });

  it("lets go of the card when the mouse was released outside of it", async () => {
    await open([card("1", "Suppe"), card("2", "Markt")]);
    const mouse = (type: string, x: number, buttons: number) => {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 300, button: 0, buttons });
      Object.defineProperties(ev, { pointerId: { value: 1 }, pointerType: { value: "mouse" } });
      fireEvent(front()!, ev);
    };
    mouse("pointerdown", 200, 1); // the release happens outside and is never seen
    mouse("pointermove", 340, 0);
    expect(front()!.style.transform).toBe("");
    mouse("pointerup", 340, 0);
    // The next press works as usual.
    mouse("pointerdown", 200, 1);
    mouse("pointermove", 260, 1);
    mouse("pointermove", 340, 1);
    expect(front()!.style.transform).toContain("translateX(140px)");
    mouse("pointerup", 340, 0);
    await waitFor(() => expect(frontTitle()).toBe("Markt"));
    expect(api.sendFeedVerdict.mock.calls).toEqual([["1", "like"]]);
  });

  it("lists rejected topics apart from wishes and lets them be removed", async () => {
    api.removeFeedPreference.mockResolvedValue(["Garten"]);
    await open([card("1", "Suppe")], ["Garten", "Weniger: Autorennen"]);
    press("Auswahl, Wünsche und Füllen");
    expect(screen.getByText("Nicht mehr (1)")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Weniger: Autorennen entfernen"));
    await waitFor(() => expect(screen.queryByText("Nicht mehr (1)")).toBeNull());
    expect(api.removeFeedPreference).toHaveBeenCalledWith("Weniger: Autorennen");
    expect(screen.getByText("Garten")).toBeTruthy();
  });

  it("does not swap the card in front when new ones arrive, nor bring back a judged one", async () => {
    vi.useFakeTimers();
    const old = [card("5", "Suppe"), card("6", "Markt")];
    api.fetchFeed.mockResolvedValue(answer(old, [], true));
    let save: (prefs: string[]) => void = () => undefined;
    api.sendFeedVerdict.mockImplementation(() => new Promise((r) => (save = r)));
    render(<FeedView profiles={profiles} onStartBotWithPrompt={vi.fn()} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    press("Nicht mehr");
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(frontTitle()).toBe("Markt");
    // The answer still holds the rejected card, because saving has not finished yet.
    api.fetchFeed.mockResolvedValue(answer([card("1", "Neu"), ...old]));
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(frontTitle()).toBe("Markt");
    expect(screen.getByText("noch 2 Karten")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("1 neue Karte");
    await act(async () => save([]));
  });
});
