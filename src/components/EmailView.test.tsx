import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { HermesMessagingPlatform, HermesProfile } from "../../shared/types";
import * as api from "../lib/hermesApi";
import { EmailView } from "./EmailView";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const variable = (key: string, prompt: string, is_set: boolean, is_password = false) => ({
  key, prompt, is_set, is_password, required: true, description: "", help: "", url: null, advanced: false,
});

it("says that a value is set without showing any of it, and that only the chat by mail is off", async () => {
  const platform = {
    id: "email", name: "Email", description: "", enabled: false, configured: true, gateway_running: true,
    state: "disabled", error_code: null, error_message: null, updated_at: null, home_channel: null,
    env_vars: [
      // an older server may still send the preview
      { ...variable("EMAIL_PASSWORD", "Email password", true, true), redacted_value: "«redacted:abcd...wxyz»" },
      variable("EMAIL_SMTP_PORT", "SMTP port", false),
    ],
  } as HermesMessagingPlatform;
  vi.spyOn(api, "fetchMessagingPlatforms").mockResolvedValue([platform] as never);
  vi.spyOn(api, "fetchCronJobs").mockResolvedValue([]);
  render(<EmailView profiles={[{ name: "mika" } as HermesProfile]} onOpenBotChat={vi.fn()} />);

  expect(await screen.findByText("Chat per Mail aus")).toBeTruthy();
  expect(screen.getByText("gesetzt")).toBeTruthy();
  expect(screen.getByText("nicht gesetzt")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/redacted|abcd|wxyz|Deaktiviert/);
  expect(screen.getByText(/Mail-Routinen können es nutzen/)).toBeTruthy();
});
