import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetchServerUiPreferences: vi.fn(), updateServerUiPreferences: vi.fn(async (patch: object) => patch) }));
const pics = vi.hoisted(() => ({ saveGroupAvatar: vi.fn(async () => {}), refreshGroupAvatars: vi.fn(async () => {}), useGroupAvatars: () => ({}) }));
vi.mock("../lib/hermesApi", async (original) => ({ ...(await original<object>()), ...api }));
vi.mock("../lib/groupAvatars", async (original) => ({ ...(await original<object>()), ...pics }));
vi.mock("../lib/imageGen", async (original) => ({ ...(await original<object>()), cropToJpeg: async (b: Blob) => b }));
vi.mock("./ImageGenSheet", () => ({
  ImageGenSheet: ({ onPick }: { onPick: (b: Blob, i: object) => Promise<void> }) => (
    <button onClick={() => void onPick(new Blob(["x"]), { style: "anime", styleLabel: "Anime", subject: "Regen" })}>Bild nehmen</button>
  ),
}));
import { setWantedImage, takeResumePoint } from "../lib/resumePoint";
import { ChatThemesSheet } from "./ChatThemesSheet";

afterEach(() => {
  cleanup();
  setWantedImage(null);
  localStorage.clear();
  vi.clearAllMocks();
});

it("opens the picture window again after a restart and keeps the saved backgrounds it has not loaded yet", async () => {
  localStorage.setItem("hermes-pocket.resume", JSON.stringify({ image: "background", at: Date.now() }));
  takeResumePoint();
  const saved = [{ id: "a", name: "Wald" }, { id: "b", name: "Meer" }];
  api.fetchServerUiPreferences.mockRejectedValueOnce(new TypeError("Load failed")).mockResolvedValue({ chatThemes: saved, updatedAt: 1 });
  render(<ChatThemesSheet open onClose={() => {}} />);
  await act(async () => {});
  await act(async () => void fireEvent.click(screen.getByText("Bild nehmen")));
  expect(api.updateServerUiPreferences).toHaveBeenCalledWith(
    { chatThemes: [...saved, { id: expect.any(String), name: "Anime: Regen" }] },
    1
  );
});
