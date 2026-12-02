/**
 * Desktop vs. mobile Enter-key behavior for chat composers:
 * - Desktop (fine pointer + hover, e.g. PC/Mac browser): Enter sends, Shift+Enter inserts a newline.
 * - Mobile / touch (iPhone, Android): Enter inserts a newline; send button sends.
 * - Cmd/Ctrl+Enter always sends on any platform.
 * - IME composition events never trigger send.
 */

export function isDesktopKeyboardEnvironment(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export interface ComposerKeyLike {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  nativeEvent?: { isComposing?: boolean };
}

export function shouldSubmitComposerOnKeyDown(
  e: ComposerKeyLike,
  isDesktop: boolean = isDesktopKeyboardEnvironment()
): boolean {
  if (e.key !== "Enter") return false;
  if (e.nativeEvent?.isComposing) return false;
  if (e.metaKey || e.ctrlKey) return true;
  if (isDesktop && !e.shiftKey && !e.altKey) return true;
  return false;
}

export interface ClipboardDataLike {
  items?: ArrayLike<{ kind?: string; type?: string; getAsFile?: () => File | null }>;
  files?: ArrayLike<File>;
}

/**
 * Extracts image File objects from a browser paste event's clipboardData
 * (works for Windows Snipping Tool, macOS screenshots, "Copy Image", and iOS paste).
 */
export function extractPastedImages(data: ClipboardDataLike | null | undefined): File[] {
  if (!data) return [];
  const out: File[] = [];
  const seen = new Set<string>();

  const pushFile = (raw: File | null | undefined) => {
    if (!raw) return;
    const type = (raw.type || "").toLowerCase();
    if (!type.startsWith("image/")) return;
    const key = `${raw.name}:${raw.size}:${raw.type}`;
    if (seen.has(key)) return;
    seen.add(key);

    // Ensure unnamed clipboard screenshots get a clean filename with extension
    if (!raw.name || raw.name === "image.png" || raw.name === "blob") {
      const ext = type.split("/")[1]?.replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "") || "png";
      try {
        out.push(new File([raw], `bild-${Date.now()}.${ext}`, { type: raw.type || `image/${ext}` }));
        return;
      } catch {
        // Fallback to raw File if File constructor is unavailable
      }
    }
    out.push(raw);
  };

  if (data.items) {
    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      if (item && item.kind === "file" && (item.type || "").toLowerCase().startsWith("image/")) {
        pushFile(item.getAsFile?.());
      }
    }
  }
  if (out.length === 0 && data.files) {
    for (let i = 0; i < data.files.length; i++) {
      pushFile(data.files[i]);
    }
  }
  return out;
}
