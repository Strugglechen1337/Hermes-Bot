import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hydrateVaultPinHash } from "../lib/privateVault";
import { PrivateVaultSheet } from "./PrivateVaultSheet";

const props = {
  open: true,
  unlocked: false,
  privateProfiles: [],
  regularProfiles: [],
  avatars: {},
  onLock: vi.fn(),
  onOpenPrivateBot: vi.fn(),
  onToggleBotPrivate: vi.fn(async () => undefined),
  onCreatePrivateBot: vi.fn(),
  onClose: vi.fn(),
};

describe("private vault on a new device", () => {
  afterEach(() => localStorage.clear());

  it("stays closed until it is known whether a PIN is set, then asks for it", () => {
    const onUnlocked = vi.fn();
    const { rerender } = render(<PrivateVaultSheet {...props} ready={false} onUnlocked={onUnlocked} />);
    expect(onUnlocked).not.toHaveBeenCalled();
    expect(screen.queryByText(/Neuer privater Bot/)).toBeNull();
    hydrateVaultPinHash("a".repeat(64));
    rerender(<PrivateVaultSheet {...props} ready onUnlocked={onUnlocked} />);
    expect(onUnlocked).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText(/PIN eingeben/)).toBeTruthy();
  });

  it("opens without a question when there is no PIN", () => {
    const onUnlocked = vi.fn();
    render(<PrivateVaultSheet {...props} ready onUnlocked={onUnlocked} />);
    expect(onUnlocked).toHaveBeenCalledTimes(1);
  });
});
