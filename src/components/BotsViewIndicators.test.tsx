// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HermesProfile } from "../../shared/types";
import { setWantedImage, takeResumePoint, usePictureWindow } from "../lib/resumePoint";
import { BotsView } from "./BotsView";

/** Lets lookups that settle right after a synchronous render (link previews, push status) land inside act(). */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

function makeProfile(
  name: string,
  title: string,
  pocketMeta?: Record<string, unknown>
): HermesProfile {
  return {
    name,
    is_default: name === "default",
    model: "claude-sonnet-4",
    provider: "anthropic",
    has_env: true,
    skill_count: 1,
    gateway_running: true,
    description: `Beschreibung für ${title}`,
    display_name: title,
    bot_title: title,
    ...(pocketMeta ? { ui_meta: { "hermes-pocket": pocketMeta } } : {}),
  };
}

describe("BotsView unread indicators and Chief showcase", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("opens a bot's picture window again after a restart, but never a private bot's", async () => {
    const restart = (privateProfileNames: string[]) => {
      localStorage.setItem("hermes-pocket.resume", JSON.stringify({ image: "avatar:mika", at: Date.now() }));
      takeResumePoint();
      return render(
        <BotsView
          profiles={[makeProfile("nova", "Nova"), makeProfile("mika", "Mika")]} avatars={{}} privateProfileNames={privateProfileNames}
          loading={false} error={null} wsState="connected" selectedBotName={null}
          onSelectBot={() => undefined} onRefreshProfiles={() => undefined} onAvatarChange={() => undefined}
        />
      );
    };
    const first = restart([]);
    await settle();
    expect(screen.getByText("Profilbild erzeugen")).toBeTruthy();
    expect(screen.getByLabelText("Wie soll Mika aussehen? (optional)")).toBeTruthy();
    first.unmount();
    restart(["mika"]);
    await settle();
    expect(screen.queryByText("Profilbild erzeugen")).toBeNull();
    act(() => setWantedImage(null));
  });

  it("opens a bot's picture window when its notification is tapped, once and without losing open settings", async () => {
    const view = (
      <BotsView
        profiles={[makeProfile("nova", "Nova"), makeProfile("mika", "Mika")]} avatars={{}} layoutMode="list-only"
        loading={false} error={null} wsState="connected" selectedBotName={null}
        onSelectBot={() => undefined} onRefreshProfiles={() => undefined} onAvatarChange={() => undefined}
      />
    );
    const tapped = async (owner: string) => {
      await act(async () => setWantedImage(owner));
      await settle();
    };
    const subject = (bot: string) => screen.queryByLabelText(`Wie soll ${bot} aussehen? (optional)`);
    const { unmount } = render(view);
    await settle();
    await tapped("avatar:nova");
    expect(subject("Nova")).toBeTruthy();
    // Nova's settings are open, perhaps with something typed: Mika's turn comes when they are closed.
    await tapped("avatar:mika");
    expect(subject("Mika")).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(subject("Nova")).toBeNull());
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(subject("Mika")).toBeTruthy());
    unmount();

    // On a wide screen the settings can already be open beside the list; then these show the window and no second ones open.
    const Settings = () => <p>{usePictureWindow("avatar:mika")[0] ? "Fenster offen" : "Fenster zu"}</p>;
    render(<>{view}<Settings /></>);
    await settle();
    await tapped("avatar:mika");
    expect(screen.getByText("Fenster offen")).toBeTruthy();
    expect(document.querySelector(".sheet-backdrop")).toBeNull();
  });

  it("renders Chief and pinned bots in the top showcase with star & unread badges, and unread badges on list items", async () => {
    const onSelectBot = vi.fn();
    const profiles = [
      makeProfile("nova", "Nova Chief", { chief: true }),
      makeProfile("mika", "Mika", { pinned: true }),
      makeProfile("lena", "Lena Kalender"),
    ];

    render(
      <BotsView
        profiles={profiles}
        avatars={{}}
        unreadByBot={{
          nova: {
            count: 2,
            latestTimestampMs: Date.now(),
            preview: "Ich habe alles vorbereitet.",
          },
          lena: {
            count: 1,
            latestTimestampMs: Date.now(),
            preview: "Termin um 15 Uhr steht!",
          },
        }}
        loading={false}
        error={null}
        wsState="connected"
        selectedBotName={null}
        onSelectBot={onSelectBot}
        onRefreshProfiles={() => undefined}
        onAvatarChange={() => undefined}
      />
    );

    // Chief showcase contains Nova Chief (with unread count 2) & Mika
    const showcase = screen.getByLabelText("Chef und angeheftete Bots");
    expect(showcase).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Nova Chief \(Chef\) – 2 neue Nachrichten/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mika" })).toBeInTheDocument();

    // Non-showcase bot Lena shows unread preview & badge count 1 in the list below
    expect(screen.getByText("Termin um 15 Uhr steht!")).toBeInTheDocument();
    expect(screen.getByLabelText("1 neue Nachricht")).toHaveTextContent("1");

    // Clicking Nova opens her chat
    fireEvent.click(
      screen.getByRole("button", { name: /Nova Chief \(Chef\) – 2 neue Nachrichten/i })
    );
    expect(onSelectBot).toHaveBeenCalledWith("nova");
    await settle();
  });

  it("keeps unavailable personality text untouched when editing the description", async () => {
    const refresh = vi.fn();
    const writes: string[]=[];
    const api=vi.spyOn(globalThis,"fetch").mockImplementation(async (url,options)=>{
      if(options?.method==="PUT")writes.push(String(url));
      if(String(url).endsWith("/soul"))return Response.json({detail:"not available"},{status:503});
      return Response.json({});
    });
    try {
      render(<BotsView profiles={[makeProfile("nova","Nova")]} avatars={{}} loading={false} error={null}
        wsState="connected" selectedBotName={null} onSelectBot={vi.fn()} onRefreshProfiles={refresh} onAvatarChange={vi.fn()}/>);
      fireEvent.click(screen.getByRole("button",{name:"Nova verwalten"}));
      fireEvent.click(await screen.findByText("Persönlichkeit"));
      expect(await screen.findByText("Erneut laden")).toBeTruthy();
      expect(screen.getByLabelText("Persönlichkeit und Anweisungen")).toBeDisabled();
      expect(screen.queryByText("Profil speichern")).toBeNull();
      fireEvent.click(screen.getByText("Name & Beschreibung"));
      fireEvent.change(screen.getByLabelText("Kurzbeschreibung"),{target:{value:"Neu"}});
      fireEvent.click(screen.getByText("Profil speichern"));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(writes).toEqual(["/api/profiles/nova/description"]);
    } finally {api.mockRestore();}
  });

  it("reveals actions only on a horizontal swipe without hiding the bot", async () => {
    const hide = vi.fn();
    render(<BotsView profiles={[makeProfile("nova", "Nova")]} avatars={{}} loading={false}
      error={null} wsState="connected" selectedBotName={null} onSelectBot={vi.fn()}
      onRefreshProfiles={vi.fn()} onAvatarChange={vi.fn()} onToggleHideProfile={hide}
      pendingBots={["nova"]} />);
    const row = screen.getByText("Wartet auf Freigabe");
    const swipe = (x: number, y: number) => {
      fireEvent.touchStart(row, { touches: [{ clientX: 220, clientY: 100 }] });
      fireEvent.touchEnd(row, { touches: [], changedTouches: [{ clientX: x, clientY: y }] });
    };
    swipe(160, 200);
    expect(screen.queryByText("Anheften")).toBeNull();
    swipe(110, 108);
    expect(screen.getByText("Anheften")).toBeVisible();
    expect(screen.getByText("Ausblenden")).toBeVisible();
    expect(hide).not.toHaveBeenCalled();
    swipe(300, 103);
    expect(screen.queryByText("Ausblenden")).toBeNull();
    await settle();
  });

  function openNova() {
    const refresh = vi.fn();
    render(<BotsView profiles={[makeProfile("nova", "Nova")]} avatars={{}} loading={false}
      error={null} wsState="connected" selectedBotName={null} onSelectBot={vi.fn()}
      onRefreshProfiles={refresh} onAvatarChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Nova verwalten" }));
    return refresh;
  }

  it("retries only the failed personality write after saving the description", async () => {
    const writes: string[] = [];
    const api = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
      if (options?.method === "PUT") {
        writes.push(String(url));
        if (writes.length === 2) return Response.json({ detail: "Fehler" }, { status: 503 });
      }
      return Response.json({ soul: "Original" });
    });
    try {
      const refresh = openNova();
      fireEvent.click(await screen.findByText("Name & Beschreibung"));
      fireEvent.change(screen.getByLabelText("Kurzbeschreibung"), { target: { value: "Neu" } });
      fireEvent.click(screen.getByText("Persönlichkeit"));
      fireEvent.change(await screen.findByDisplayValue("Original"), { target: { value: "Anders" } });
      fireEvent.click(screen.getByText("Profil speichern"));
      expect(await screen.findByText(/Bereits gespeichert: Kurzbeschreibung/)).toBeInTheDocument();
      fireEvent.click(screen.getByText("Profil speichern"));
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
      expect(writes).toEqual(["/api/profiles/nova/description", "/api/profiles/nova/soul", "/api/profiles/nova/soul"]);
    } finally { api.mockRestore(); }
  });

  it("preserves a style draft across profile saves and checks before discarding it", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const api = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ soul: "Original", style: { tone: "standard", length: "normal", emoji: "auto", custom: "" } }));
    try {
      const refresh = openNova();
      fireEvent.click(await screen.findByText("Schreibstil"));
      await waitFor(() => expect(screen.getByText("Herzlich")).toBeEnabled());
      fireEvent.click(screen.getByText("Herzlich"));
      fireEvent.click(screen.getByText("Name & Beschreibung"));
      fireEvent.change(screen.getByLabelText("Kurzbeschreibung"), { target: { value: "Neu" } });
      fireEvent.click(screen.getByText("Profil speichern"));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      fireEvent.click(screen.getByLabelText("Schließen"));
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Schreibstil"));
      expect(screen.getByText("Herzlich")).toHaveClass("on");
      fireEvent.click(screen.getByText("Speichern"));
      await screen.findByText(/Neue Chats nutzen den Stil/);
      fireEvent.click(screen.getByLabelText("Schließen"));
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Bot-Einstellungen")).toBeNull();
    } finally {
      confirm.mockRestore();
      api.mockRestore();
    }
  });

  it("allows marking any bot as Chief directly from the bot list manage menu (⋯)", async () => {
    const profiles = [
      makeProfile("nova", "Nova"),
      makeProfile("mika", "Mika"),
    ];

    render(
      <BotsView
        profiles={profiles}
        avatars={{}}
        loading={false}
        error={null}
        wsState="disconnected"
        selectedBotName={null}
        onSelectBot={() => undefined}
        onRefreshProfiles={() => undefined}
        onAvatarChange={() => undefined}
      />
    );

    // Open manage sheet from the bot list row
    fireEvent.click(screen.getByRole("button", { name: "Nova verwalten" }));

    fireEvent.click(await screen.findByText("Anzeige & Mitteilungen"));
    const chiefBtn = await screen.findByRole("switch", { name: "Chef-Bot" });
    expect(chiefBtn).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Oben anheften/i })).toBeInTheDocument();

    fireEvent.click(chiefBtn);

    // Nova is now promoted to the top Chief showcase
    expect(screen.getByLabelText("Chef und angeheftete Bots")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nova (Chef)" })).toBeInTheDocument();
  });
});
