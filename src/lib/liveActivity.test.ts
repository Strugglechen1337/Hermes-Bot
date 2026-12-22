import { describe, expect, it } from "vitest";
import { describeCurrentPage } from "../../server/browserDesktop";
import { attachmentSuggestions, memberActivityLabel, toolActivityLabel } from "./liveActivity";

describe("live activity", () => {
  it("labels tools in German", () => {
    expect(toolActivityLabel("browser_exec")).toBe("bedient den Browser…");
    expect(toolActivityLabel("message_agent")).toBe("fragt Teamkollegen…");
    expect(toolActivityLabel("web_search")).toBe("sucht im Web…");
    expect(memberActivityLabel({ status: "running", tool: "web_search" })).toBe("sucht im Web…");
    expect(memberActivityLabel({ status: "running" })).toBe("schreibt…");
    expect(memberActivityLabel({ status: "queued" })).toBe("ist gleich dran…");
    expect(toolActivityLabel("read_file")).toBe("liest Dateien…");
    expect(toolActivityLabel("irgendwas")).toBe("arbeitet…");
  });
  it("offers different one-tap actions for photos and files", () => {
    expect(attachmentSuggestions(true).map((s) => s.label)).toContain("Text abtippen");
    expect(attachmentSuggestions(false).map((s) => s.label)).toContain("Zusammenfassen");
    expect(attachmentSuggestions(true)).toHaveLength(4);
  });
  it("describes the current page by host and title only", () => {
    expect(
      describeCurrentPage([
        { type: "service_worker", url: "https://sw.example/" },
        { type: "page", url: "chrome://newtab/", title: "Neuer Tab" },
        { type: "page", url: "https://www.amazon.de/gp/cart/view.html?secret=1", title: "Amazon.de  Warenkorb" },
      ])
    ).toEqual({ host: "amazon.de", title: "Amazon.de Warenkorb" });
    expect(describeCurrentPage([])).toBeNull();
  });
});
