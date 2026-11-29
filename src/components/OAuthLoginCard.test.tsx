import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  fetchOAuthProviders: vi.fn(),
  startOAuthLogin: vi.fn(),
  pollOAuthLogin: vi.fn(),
  cancelOAuthSession: vi.fn(),
  disconnectOAuthProvider: vi.fn(),
}));
vi.mock("../lib/hermesApi", () => api);

import { OAuthLoginCard } from "./OAuthLoginCard";

const provider = (loggedIn: boolean) => ({
  id: "openai-codex",
  name: "ChatGPT or Codex Subscription",
  flow: "device_code",
  disconnectable: true,
  status: { logged_in: loggedIn },
});

describe("OAuthLoginCard", () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    api.cancelOAuthSession.mockResolvedValue(undefined);
  });
  afterEach(() => cleanup());

  it("shows the code, waits for approval and then reports success", async () => {
    api.fetchOAuthProviders.mockResolvedValueOnce([provider(false)]).mockResolvedValue([provider(true)]);
    api.startOAuthLogin.mockResolvedValue({
      session_id: "sess-123456",
      user_code: "ABCD-1234",
      verification_url: "https://auth.openai.com/codex/device",
      expires_in: 900,
      poll_interval: 5,
    });
    let approve: (v: { status: string }) => void = () => undefined;
    api.pollOAuthLogin
      .mockResolvedValueOnce({ status: "pending" })
      .mockImplementationOnce(() => new Promise((resolve) => (approve = resolve)));
    render(<OAuthLoginCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Anmelden" }));
    expect(await screen.findByText(/ABCD-1234/)).toBeInTheDocument();
    expect(screen.getByText(/Warte auf deine Bestätigung/)).toBeInTheDocument();
    await waitFor(() => expect(api.pollOAuthLogin).toHaveBeenCalledTimes(2));
    approve({ status: "approved" });
    await waitFor(() => expect(screen.getByText(/Angemeldet\./)).toBeInTheDocument());
    expect(api.pollOAuthLogin).toHaveBeenCalledWith("openai-codex", "sess-123456", 10);
    expect(screen.getByText("Verbunden")).toBeInTheDocument();
  });

  it("shows the reason when the login fails, and can cancel a waiting login", async () => {
    api.fetchOAuthProviders.mockResolvedValue([provider(false)]);
    api.startOAuthLogin.mockRejectedValueOnce(new Error("OpenAI rejected the device-code login request."));
    render(<OAuthLoginCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Anmelden" }));
    expect(await screen.findByText(/OpenAI rejected/)).toBeInTheDocument();

    api.startOAuthLogin.mockResolvedValue({
      session_id: "sess-654321",
      user_code: "WXYZ-9999",
      verification_url: "https://auth.openai.com/codex/device",
      expires_in: 900,
      poll_interval: 5,
    });
    api.pollOAuthLogin.mockImplementation(() => new Promise(() => undefined));
    fireEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    expect(await screen.findByText(/WXYZ-9999/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(api.cancelOAuthSession).toHaveBeenCalledWith("sess-654321"));
    expect(screen.queryByText(/WXYZ-9999/)).not.toBeInTheDocument();
  });

  it("renders nothing when Hermes offers no account sign-in", async () => {
    api.fetchOAuthProviders.mockResolvedValue([]);
    const { container } = render(<OAuthLoginCard />);
    await waitFor(() => expect(api.fetchOAuthProviders).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
