// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SafeMarkdown, extractWebSearchImages, shareOrSaveLocalMedia } from "./SafeMarkdown";

/** Lets lookups that settle right after a synchronous render (link previews, push status) land inside act(). */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
});

describe("SafeMarkdown", () => {
  it("renders bold, inline code, lists, and code blocks safely without executing HTML", () => {
    const { container } = render(
      <SafeMarkdown
        text={
          "Hallo **Mika**, prüfe `inbox`:\n\n- Punkt eins\n- <script>alert('xss')</script>\n\n```ts\nconst ok = true;\n```"
        }
      />
    );

    expect(screen.getByText("Mika").tagName).toBe("STRONG");
    expect(screen.getByText("inbox").tagName).toBe("CODE");
    expect(screen.getByText("Punkt eins")).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>alert('xss')</script>")).toBeInTheDocument();
    expect(screen.getByText("const ok = true;")).toBeInTheDocument();
  });

  it("renders web search markdown images & direct image URLs in a horizontal swipeable carousel with lightbox", () => {
    const text =
      "Hier sind passende Ergebnisse:\n\n" +
      "[![Produkt Eins](https://cdn.example.com/img1.jpg)](https://shop.example.com/p1)\n" +
      "![Produkt Zwei](https://cdn.example.com/img2.webp?w=600)\n" +
      "https://cdn.example.com/img3.png\n" +
      "Und ein Link: [Mehr Infos](https://shop.example.com/info)";

    render(<SafeMarkdown text={text} />);

    expect(screen.getByText(/Hier sind passende Ergebnisse/i)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Mehr Infos" });
    expect(link).toHaveAttribute("href", "https://shop.example.com/info");

    const carousel = screen.getByLabelText("Bilder aus der Websuche");
    const imgs = carousel.querySelectorAll("img");
    expect(imgs).toHaveLength(3);
    expect(imgs[0]).toHaveAttribute("src", "https://cdn.example.com/img1.jpg");
    expect(imgs[1]).toHaveAttribute("src", "https://cdn.example.com/img2.webp?w=600");
    expect(imgs[2]).toHaveAttribute("src", "https://cdn.example.com/img3.png");

    // Tap first image to open fullscreen lightbox
    fireEvent.click(screen.getByRole("button", { name: /Bild vergrößern: Produkt Eins/i }));
    const dialog = screen.getByRole("dialog", { name: "Produkt Eins" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Quelle öffnen/i })).toHaveAttribute(
      "href",
      "https://shop.example.com/p1"
    );

    // Close lightbox
    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Graceful fallback if an external image fails to load
    fireEvent.error(imgs[1]);
    expect(screen.getByText("Bild öffnen")).toBeInTheDocument();
  });

  it("never renders unsafe javascript: or data: image URLs", () => {
    const { images } = extractWebSearchImages(
      "![bad](javascript:alert(1)) ![also-bad](data:text/html,<script>1</script>)"
    );
    expect(images).toHaveLength(0);
  });

  it("renders native Hermes MEDIA:/path attachments directly inline instead of raw paths", () => {
    const text =
      "Klar, hier ist dein Bild:\n\n" +
      "MEDIA:/home/user/.hermes/profiles/anna-coding/cache/scratch/anime-charakter.png";

    render(<SafeMarkdown text={text} />);

    expect(screen.getByText(/Klar, hier ist dein Bild/i)).toBeInTheDocument();
    expect(screen.queryByText(/MEDIA:/i)).toBeNull();

    const img = screen.getByRole("img", { name: "anime-charakter.png" });
    expect(img).toHaveAttribute(
      "src",
      "/api/pocket/media?path=%2Fhome%2Fuser%2F.hermes%2Fprofiles%2Fanna-coding%2Fcache%2Fscratch%2Fanime-charakter.png"
    );

    fireEvent.click(screen.getByRole("button", { name: /Bild vergrößern: anime-charakter\.png/i }));
    expect(screen.getByRole("dialog", { name: "anime-charakter.png" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Kopieren/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Teilen \/ Sichern/i })).toBeInTheDocument();
  });

  it("renders markdown links nested inside bold/italic text as clickable favicon link chips", () => {
    const text =
      "- **[Alza](https://www.alza.de/gaming/ps-portal.htm):** 238,89 €\n" +
      "- **[MediaMarkt](https://www.mediamarkt.de/de/product/ps-portal.html): 244,99 €**";

    const { container } = render(<SafeMarkdown text={text} />);

    const alza = screen.getByRole("link", { name: "Alza" });
    expect(alza).toHaveAttribute("href", "https://www.alza.de/gaming/ps-portal.htm");
    expect(alza.className).toContain("md-link-chip");

    const mm = screen.getByRole("link", { name: "MediaMarkt" });
    expect(mm).toHaveAttribute("href", "https://www.mediamarkt.de/de/product/ps-portal.html");

    const favicons = container.querySelectorAll("img.md-link-favicon");
    expect(favicons).toHaveLength(2);
    expect(favicons[0].getAttribute("src")).toContain("alza.de");
    expect(favicons[1].getAttribute("src")).toContain("mediamarkt.de");
  });

  it("renders markdown pipe tables into styled responsive tables with inline links", () => {
    const text =
      "### Preisvergleich\n\n" +
      "| Shop | Preis |\n" +
      "| --- | --- |\n" +
      "| **[Alza](https://www.alza.de/p1)** | 238,89 € |\n" +
      "| MediaMarkt | 244,99 € |";

    const { container } = render(<SafeMarkdown text={text} />);
    expect(screen.getByText("Preisvergleich").tagName).toBe("H4");
    const table = container.querySelector("table.md-table");
    expect(table).not.toBeNull();
    expect(screen.getByText("Shop").tagName).toBe("TH");
    expect(screen.getByText("238,89 €").tagName).toBe("TD");
    expect(screen.getByRole("link", { name: "Alza" })).toHaveAttribute("href", "https://www.alza.de/p1");
  });

  it("renders Hermes [Image attached at: /path] user uploads inline as real images", () => {
    const text =
      "Bitte schau dir dieses Bild an.\n\n" +
      "[Image attached at: /home/user/.hermes/profiles/mika/cache/documents/native-inputs/abc123/upload__gbjdk4h.jpeg]\n" +
      "[screenshot]";

    render(<SafeMarkdown text={text} />);
    expect(screen.getByText(/Bitte schau dir dieses Bild an/i)).toBeInTheDocument();
    expect(screen.queryByText(/Image attached at/i)).toBeNull();
    expect(screen.queryByText(/\[screenshot\]/i)).toBeNull();
    const img = screen.getByRole("img", { name: "upload__gbjdk4h.jpeg" });
    expect(img).toHaveAttribute(
      "src",
      "/api/pocket/media?path=%2Fhome%2Fuser%2F.hermes%2Fprofiles%2Fmika%2Fcache%2Fdocuments%2Fnative-inputs%2Fabc123%2Fupload__gbjdk4h.jpeg"
    );
  });

  it("renders bare local .hermes video paths inline as a video player with share/save button", () => {
    const text =
      "Das Video ist mit Ton heruntergeladen:\n\n" +
      "/home/user/.hermes/cache/scratch/threads-baox/threads-video.mp4";

    const { container } = render(<SafeMarkdown text={text} />);
    expect(screen.getByText(/Das Video ist mit Ton heruntergeladen/i)).toBeInTheDocument();
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("src")).toContain("threads-video.mp4");
    expect(screen.getByRole("button", { name: /Teilen \/ Sichern/i })).toBeInTheDocument();
  });

  it("strips Hermes @file refs and Attached Context boilerplate into a clean PDF card", () => {
    const text =
      "@file:/home/user/.hermes/profiles/lena-kalender/attachments/web-abc123-Termine.pdf\n\n" +
      "Bitte Termine in den Kalender eintragen\n\n" +
      "--- Attached Context ---\n\n" +
      "📎 @file:/home/user/.hermes/profiles/lena-kalender/attachments/web-abc123-Termine.pdf (application/pdf, 128.3 KB) — binary file, not inlined as text. It is available on disk at `/home/user/.hermes/profiles/lena-kalender/attachments/web-abc123-Termine.pdf`. Use your tools to work with it.";

    render(<SafeMarkdown text={text} />);
    expect(screen.getByText(/Bitte Termine in den Kalender eintragen/i)).toBeInTheDocument();
    expect(screen.queryByText(/Attached Context/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/binary file, not inlined/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/@file:/i)).not.toBeInTheDocument();
    expect(screen.getByText(/web-abc123-Termine\.pdf/i)).toBeInTheDocument();
  });
});

describe("loose lists with link items", () => {
  it("keeps items separated by blank lines in one list and shows them as cards", async () => {
    const text =
      "Diese drei:\n\n" +
      "1. [Rosa Babydoll mit String](https://shop.de/a) – kurz und weit schwingend, mit Spitze. **34,95 €**\n\n" +
      "1. [Schwarzes Tüll-Babydoll](https://shop.de/b) – elegant mit zartem Tüll und Trägern. **52,00 €**\n\n" +
      "1. [Babydoll mit Spitze](https://shop.de/c) – in Rot oder Schwarz, tiefer Ausschnitt. **17,95 €**";
    const { container } = render(<SafeMarkdown text={text} />);
    expect(container.querySelectorAll(".md-product-card")).toHaveLength(3);
    expect(container.querySelectorAll("ol")).toHaveLength(0);
    await settle();
  });
});

describe("leading suggestion card", () => {
  it("stands first in the carousel and replaces its duplicate result", async () => {
    const text =
      "1. [Rosa Babydoll](https://shop.de/a) – kurz und weit schwingend, mit Spitze. 34,95 €\n\n" +
      "1. [Tüll-Babydoll](https://shop.de/b) – elegant mit zartem Tüll und Trägern. 52,00 €";
    const { container } = render(
      <SafeMarkdown text={text} leadingHrefs={["https://shop.de/b"]} leadingCards={<div className="deal-card" data-testid="lead">Vorschlag</div>} />
    );
    const carousel = container.querySelector(".md-product-carousel")!;
    expect((carousel.firstElementChild as HTMLElement).dataset.testid).toBe("lead");
    expect(carousel.querySelectorAll(".md-product-card")).toHaveLength(1);
    await settle();
  });
});

describe("results with the link under each bullet", () => {
  it("renders them as cards", async () => {
    const text =
      "Drei Stücke:\n\n" +
      "- **Negligé A** – mein Favorit für dich, 19,99 €, Größen 52/54 gelistet.\n  [Bei bonprix ansehen](https://bonprix.de/a)\n\n" +
      "- **Negligé B** – schlicht und feminin, 20,99 €, Größen 52/54 gelistet.\n  [Bei bonprix ansehen](https://bonprix.de/b)\n\n" +
      "Preise zzgl. Versand.";
    const { container } = render(<SafeMarkdown text={text} />);
    expect(container.querySelectorAll(".md-product-card")).toHaveLength(2);
    expect(container.textContent).toContain("Preise zzgl. Versand.");
    await settle();
  });
});

describe("shareOrSaveLocalMedia iOS gesture recovery", () => {
  it("caches downloaded video on NotAllowedError instead of opening raw URL, then shares immediately on retry", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["fake-mp4"], { type: "application/octet-stream" }),
    });
    const shareMock = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("User gesture expired", "NotAllowedError"))
      .mockResolvedValueOnce(undefined);
    const canShareMock = vi.fn().mockReturnValue(true);
    const openMock = vi.fn();

    const origFetch = globalThis.fetch;
    const origShare = navigator.share;
    const origCanShare = navigator.canShare;
    const origOpen = window.open;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    Object.defineProperty(navigator, "share", { value: shareMock, configurable: true });
    Object.defineProperty(navigator, "canShare", { value: canShareMock, configurable: true });
    window.open = openMock;

    try {
      const first = await shareOrSaveLocalMedia("/api/pocket/media?path=test-yt.mp4", "youtube-clip.mp4");
      expect(first).toBe("needs_tap");
      expect(openMock).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const second = await shareOrSaveLocalMedia("/api/pocket/media?path=test-yt.mp4", "youtube-clip.mp4");
      expect(second).toBe("shared");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(shareMock).toHaveBeenCalledTimes(2);
      const sharedArg = shareMock.mock.calls[1][0] as { files: File[] };
      expect(sharedArg.files[0].type).toBe("video/mp4");
    } finally {
      globalThis.fetch = origFetch;
      Object.defineProperty(navigator, "share", { value: origShare, configurable: true });
      Object.defineProperty(navigator, "canShare", { value: origCanShare, configurable: true });
      window.open = origOpen;
    }
  });
});
