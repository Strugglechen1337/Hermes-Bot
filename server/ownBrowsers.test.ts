import { describe, expect, it } from "vitest";
import { parseOwnBrowsers } from "./ownBrowsers.js";

describe("own browser registry", () => {
  it("keeps valid entries and drops anything out of range, duplicated or oddly named", () => {
    const parsed = parseOwnBrowsers({
      emma: { cdpPort: 9225, deskPort: 3020, label: "Emmas Browser" },
      mia: { cdpPort: 9225, deskPort: 3021 }, // same cdp port as emma
      lea: { cdpPort: 9223, deskPort: 3022 }, // a shared browser's port
      "../x": { cdpPort: 9226, deskPort: 3023 },
      nina: { cdpPort: 9226, deskPort: 80 },
      anna: { cdpPort: 9227, deskPort: 3024 },
    });
    expect(Object.keys(parsed).sort()).toEqual(["anna", "emma"]);
    expect(parsed.emma.label).toBe("Emmas Browser");
    expect(parsed.anna.label).toBe("Eigener Browser");
  });

  it("copes with junk", () => {
    expect(parseOwnBrowsers(null)).toEqual({});
    expect(parseOwnBrowsers([1, 2])).toEqual({});
    expect(parseOwnBrowsers("x")).toEqual({});
  });
});
