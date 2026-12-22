import { expect, it } from "vitest";
import { readAppLink } from "./appLink";

it("reads where a link or a tapped notification leads", () => {
  expect(readAppLink("/?bot=nova&session=s7")).toEqual({ to: "bot", bot: "nova", session: "s7" });
  expect(readAppLink("https://bots.example.test/?bot=nova")).toEqual({ to: "bot", bot: "nova", session: null });
  expect(readAppLink("/?tab=groups&room=r1")).toEqual({ to: "room", room: "r1" });
  expect(readAppLink("/?tab=feed")).toEqual({ to: "page", page: "feed" });
  expect(readAppLink("/?tab=routines")).toEqual({ to: "page", page: "routines" });
  expect(readAppLink("/?image=group%3Ar%401&job=0123456789abcdef&style=anime")).toEqual({
    to: "pictures", owner: "group:r@1", job: "0123456789abcdef", style: "anime",
  });
  expect(readAppLink("/?image=background")).toEqual({ to: "pictures", owner: "background", job: null, style: "" });
});

it("ignores what the app does not know", () => {
  for (const url of ["/", "/?", "/?bot=%20", "/?tab=nirgendwo", "/?image=avatar:../x", "/?image=fremd", "/#/?tab=feed"]) {
    expect(readAppLink(url)).toBeNull();
  }
  expect(readAppLink("/?image=background&job=../../x")).toMatchObject({ job: null });
});
