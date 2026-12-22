import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, ExternalLink, FileText, Image as ImageIcon, Pause, Play, Share2, Volume2, X } from "lucide-react";
import { acquirePlaybackAudioSession } from "../lib/sounds";
import { LinkCardCarousel, parseLinkList, type LinkItem } from "./LinkCardCarousel";
import { Sheet } from "./Sheet";
import { useModalDialog } from "../lib/useModalDialog";

const PdfViewer = lazy(() => import("./PdfViewer"));

interface SafeMarkdownProps {
  text: string;
  /** Cards that go first in the result-card carousel (only used when the text has one). */
  leadingCards?: React.ReactNode;
  leadingHrefs?: string[];
  /** Shows a "Jetzt kaufen" button on result cards. */
  onBuyLink?: (item: LinkItem) => void;
  buyDisabled?: boolean;
}

export interface ExtractedWebImage {
  src: string;
  alt: string;
  href?: string;
  host: string;
  isLocalMedia?: boolean;
  downloadUrl?: string;
}

export interface ExtractedLocalMedia {
  path: string;
  src: string;
  downloadUrl: string;
  filename: string;
  alt: string;
  kind: "image" | "audio" | "video" | "file";
}

const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|gif|avif)(?:[?#][^\s<>()]*)?$/i;
const AUDIO_EXT_RE = /\.(?:mp3|wav|ogg|opus|m4a|aac)$/i;
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov)$/i;

function classifyMediaKind(filePath: string): ExtractedLocalMedia["kind"] {
  if (IMAGE_EXT_RE.test(filePath)) return "image";
  if (AUDIO_EXT_RE.test(filePath)) return "audio";
  if (VIDEO_EXT_RE.test(filePath)) return "video";
  return "file";
}

function getBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || "Datei";
}

/**
 * Extracts Hermes native `MEDIA:/abs/path/to/file.ext` attachments (and local
 * markdown images pointing to `MEDIA:/...` or `/.hermes/...`) so generated
 * images, audio, video and files render directly inline inside the chat bubble
 * instead of showing raw server file paths.
 */
export function extractLocalMediaAttachments(text: string): {
  cleanedText: string;
  media: ExtractedLocalMedia[];
} {
  if (!text) return { cleanedText: "", media: [] };

  const media: ExtractedLocalMedia[] = [];
  const seen = new Set<string>();

  const pushMedia = (rawPath: string, altRaw?: string) => {
    const cleaned = rawPath.trim().replace(/[),.;:!?]+$/, "");
    if (!cleaned.startsWith("/") || cleaned.includes("..")) return;
    if (seen.has(cleaned) || media.length >= 12) return;
    seen.add(cleaned);
    const filename = getBasename(cleaned);
    const encoded = encodeURIComponent(cleaned);
    media.push({
      path: cleaned,
      src: `/api/pocket/media?path=${encoded}`,
      downloadUrl: `/api/pocket/media?path=${encoded}&download=1`,
      filename,
      alt: altRaw?.trim() || filename,
      kind: classifyMediaKind(cleaned),
    });
  };

  const segments = text.split(/(```[\s\S]*?```)/g);
  const cleanedSegments = segments.map((seg) => {
    if (seg.startsWith("```") && seg.endsWith("```")) return seg;

    // 1. Markdown image referencing MEDIA:/... or local /.hermes/... path
    let out = seg.replace(
      /!\[([^\]]*)\]\((?:MEDIA:\s*)?(\/[^\s)]+)\)/gi,
      (_m, alt: string, filePath: string) => {
        pushMedia(filePath, alt);
        return "";
      }
    );

    // 2. Native Hermes MEDIA:/path/to/file.ext (optionally backtick-wrapped)
    out = out.replace(
      /`?MEDIA:\s*(\/[^\s`<>()[\]"']+)`?/gi,
      (_m, filePath: string) => {
        pushMedia(filePath);
        return "";
      }
    );

    // 3. Hermes user-uploaded attachment tags (`[Image attached at: /abs/path]`)
    out = out.replace(
      /\[(?:Image|File|Document|Audio|Video)\s+attached\s+at:\s*(\/[^\]]+)\](?:\s*\[(?:screenshot|image|photo|bild)\])?/gi,
      (_m, filePath: string) => {
        pushMedia(filePath);
        return "";
      }
    );

    // 3b. Hermes web-upload `--- Attached Context ---` boilerplate footer + `@file:/abs/path` refs
    out = out.replace(/\n*---\s*Attached Context\s*---[\s\S]*$/i, (block) => {
      const fileRefs = block.matchAll(/@file:(\/[^\s`<>()[\]"']+)/gi);
      for (const m of fileRefs) {
        if (m[1]) pushMedia(m[1]);
      }
      return "";
    });
    out = out.replace(/@file:(\/[^\s`<>()[\]"']+)/gi, (_m, filePath: string) => {
      pushMedia(filePath);
      return "";
    });

    // 4. Bare local Hermes media paths (e.g. `/home/.../.hermes/.../video.mp4`)
    //    so downloaded videos, images, audio, and PDFs render inline with player/save button
    out = out.replace(
      /(^|[\s(`])(\/(?:home|Users|tmp|var\/tmp)\/[^\s`<>()[\]"']*\/\.hermes\/[^\s`<>()[\]"']+\.(?:mp4|webm|mov|jpe?g|png|webp|gif|avif|mp3|wav|ogg|opus|m4a|aac|pdf))(?=$|[\s)`.,;:!?])/gi,
      (_m, prefix: string, filePath: string) => {
        pushMedia(filePath);
        return prefix;
      }
    );

    out = out
      .replace(/^\s*[-*•]\s*$/gm, "")
      .replace(/\n{3,}/g, "\n\n");

    return out;
  });

  return {
    cleanedText: cleanedSegments.join("").trim(),
    media,
  };
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function stripTrailingPunctuation(url: string): { url: string; trailing: string } {
  const m = url.match(/^(.*?)([.,;:!?)\]]+)?$/);
  if (!m) return { url, trailing: "" };
  return { url: m[1] || url, trailing: m[2] || "" };
}

/**
 * Extracts safe `http(s)` images from Markdown (`![alt](url)`, `[![alt](img)](href)`)
 * and direct image URLs outside fenced code blocks so web searches render as a
 * horizontal swipeable image carousel right in chat.
 */
export function extractWebSearchImages(text: string): {
  cleanedText: string;
  images: ExtractedWebImage[];
} {
  if (!text) return { cleanedText: "", images: [] };

  const images: ExtractedWebImage[] = [];
  const seen = new Set<string>();

  const pushImage = (srcRaw: string, altRaw: string, hrefRaw?: string) => {
    const src = srcRaw.trim();
    if (!isSafeHttpUrl(src) || seen.has(src) || images.length >= 16) return;
    const href = hrefRaw && isSafeHttpUrl(hrefRaw) ? hrefRaw.trim() : undefined;
    seen.add(src);
    const host = getHostname(href || src);
    images.push({
      src,
      alt: altRaw.trim() || host || "Bild",
      ...(href ? { href } : {}),
      host,
    });
  };

  // Preserve fenced code blocks untouched
  const segments = text.split(/(```[\s\S]*?```)/g);
  const cleanedSegments = segments.map((seg) => {
    if (seg.startsWith("```") && seg.endsWith("```")) return seg;

    // 1. Linked markdown image: [![alt](imgUrl)](linkUrl)
    let out = seg.replace(
      /\[!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)\]\((https?:\/\/[^\s)]+)\)/g,
      (_m, alt: string, imgUrl: string, linkUrl: string) => {
        pushImage(imgUrl, alt, linkUrl);
        return "";
      }
    );

    // 2. Standard markdown image: ![alt](imgUrl)
    out = out.replace(
      /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g,
      (_m, alt: string, imgUrl: string) => {
        pushImage(imgUrl, alt);
        return "";
      }
    );

    // 3. Bare direct image URLs on their own or inline (skip if already inside markdown link `(url)`)
    out = out.replace(
      /(^|[\s(])(https?:\/\/[^\s<>()]+?\.(?:jpe?g|png|webp|gif|avif)(?:\?[^\s<>()]*)?)/gi,
      (full, prefix: string, rawUrl: string) => {
        if (prefix === "(") return full;
        const { url, trailing } = stripTrailingPunctuation(rawUrl);
        if (!isSafeHttpUrl(url)) return full;
        pushImage(url, "");
        return trailing ? `${prefix}${trailing}` : prefix;
      }
    );

    // Collapse empty bullet lines left behind after extracting standalone images
    out = out
      .replace(/^\s*[-*•]\s*$/gm, "")
      .replace(/\n{3,}/g, "\n\n");

    return out;
  });

  return {
    cleanedText: cleanedSegments.join("").trim(),
    images,
  };
}

function formatBareUrlLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "");
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    if (!cleanPath || cleanPath === "/") return host;
    const shortPath = cleanPath.length > 26 ? `${cleanPath.slice(0, 24)}…` : cleanPath;
    return `${host}${shortPath}`;
  } catch {
    return url;
  }
}

const LinkChip: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => {
  const [iconFailed, setIconFailed] = useState(false);
  const host = getHostname(href);
  const faviconUrl = host
    ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`
    : "";

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="md-link-chip"
    >
      {faviconUrl && !iconFailed && (
        <img
          src={faviconUrl}
          alt=""
          aria-hidden="true"
          className="md-link-favicon"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setIconFailed(true)}
        />
      )}
      <span className="md-link-label">{children}</span>
      <ExternalLink size={11} className="md-link-ext" aria-hidden="true" />
    </a>
  );
};

function renderInline(line: string, keyPrefix: string, depth = 0): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches inline code, markdown links [text](https://...), bold, italic, or bare http(s) URLs
  const tokenRe =
    /(`[^`]+`|\[[^\]]+\]\(\s*https?:\/\/[^\s)]+\s*\)|\*\*[^*]+\*\*|\*[^*]+\*|https?:\/\/[^\s<>()]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(<code key={`${keyPrefix}-c-${idx++}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("[") && token.includes("](") && token.endsWith(")")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(\s*(https?:\/\/[^\s)]+)\s*\)$/);
      if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
        const labelNodes =
          depth < 2 ? renderInline(linkMatch[1], `${keyPrefix}-mlt-${idx}`, depth + 1) : linkMatch[1];
        nodes.push(
          <LinkChip key={`${keyPrefix}-ml-${idx++}`} href={linkMatch[2].trim()}>
            {labelNodes}
          </LinkChip>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("**") && token.endsWith("**")) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`}>
          {depth < 3 ? renderInline(inner, `${keyPrefix}-bi-${idx}`, depth + 1) : inner}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      const inner = token.slice(1, -1);
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`}>
          {depth < 3 ? renderInline(inner, `${keyPrefix}-ii-${idx}`, depth + 1) : inner}
        </em>
      );
    } else if (token.startsWith("http://") || token.startsWith("https://")) {
      const { url, trailing } = stripTrailingPunctuation(token);
      if (isSafeHttpUrl(url)) {
        nodes.push(
          <LinkChip key={`${keyPrefix}-a-${idx++}`} href={url}>
            {formatBareUrlLabel(url)}
          </LinkChip>
        );
        if (trailing) nodes.push(trailing);
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

const WebImageCard: React.FC<{
  item: ExtractedWebImage;
  onZoom: (img: ExtractedWebImage) => void;
}> = ({ item, onZoom }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <a
        href={item.href || item.src}
        target="_blank"
        rel="noopener noreferrer"
        className="md-image-card fallback"
      >
        <div className="md-image-fallback">
          <ImageIcon size={20} />
          <span>Bild öffnen</span>
        </div>
        <div className="md-image-meta">
          <div className="md-image-caption">{item.alt}</div>
          {item.host && (
            <div className="md-image-source">
              <span>{item.host}</span>
              <ExternalLink size={11} />
            </div>
          )}
        </div>
      </a>
    );
  }

  return (
    <div className="md-image-card">
      <button
        type="button"
        className="md-image-thumb-btn"
        aria-label={`Bild vergrößern: ${item.alt}`}
        onClick={() => onZoom(item)}
      >
        <img
          src={item.src}
          alt={item.alt}
          className="md-image-thumb"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      </button>
      <div className="md-image-meta">
        <div className="md-image-caption">{item.alt}</div>
        {item.host && (
          <a
            href={item.href || item.src}
            target="_blank"
            rel="noopener noreferrer"
            className="md-image-source"
          >
            <span>{item.host}</span>
            <ExternalLink size={11} />
          </a>
        )}
      </div>
    </div>
  );
};

const PREPARED_SHARE_TTL_MS = 120_000;
const preparedShareFiles = new Map<string, { file: File; at: number }>();

function inferMediaMime(filename: string, rawMime: string): string {
  if (rawMime && rawMime !== "application/octet-stream") return rawMime;
  const lower = filename.toLowerCase();
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return rawMime || "application/octet-stream";
}

function getPreparedShareFile(src: string): File | null {
  const entry = preparedShareFiles.get(src);
  if (!entry) return null;
  if (Date.now() - entry.at > PREPARED_SHARE_TTL_MS) {
    preparedShareFiles.delete(src);
    return null;
  }
  return entry.file;
}

function setPreparedShareFile(src: string, file: File): void {
  preparedShareFiles.delete(src);
  preparedShareFiles.set(src, { file, at: Date.now() });
  while (preparedShareFiles.size > 4) {
    const oldest = preparedShareFiles.keys().next().value;
    if (oldest !== undefined) preparedShareFiles.delete(oldest);
    else break;
  }
}

export type ShareLocalMediaResult = "shared" | "needs_tap" | "fallback";

/**
 * Opens the native iOS/mobile Share Sheet with the actual File (giving direct
 * "Video/Bild sichern" into Photos gallery, AirDrop, WhatsApp, etc. without leaving
 * the standalone PWA).
 *
 * On iOS Safari, downloading a large video takes >1-2s, which expires the tap's user
 * gesture before `navigator.share` can run and throws `NotAllowedError`. When that
 * happens, we keep the downloaded File cached in memory and return `"needs_tap"` so
 * the button switches to "Bereit · Jetzt teilen" — the follow-up tap invokes
 * `navigator.share` synchronously inside a fresh user gesture instead of opening
 * the raw video URL.
 */
export async function shareOrSaveLocalMedia(src: string, filename: string): Promise<ShareLocalMediaResult> {
  const canUseWebShare =
    typeof File !== "undefined" && typeof navigator !== "undefined" && typeof navigator.share === "function";

  // Fast path: File was already downloaded on the first tap -> invoke navigator.share synchronously
  // inside the fresh user gesture (no `await fetch` in front of it!).
  if (canUseWebShare) {
    const cached = getPreparedShareFile(src);
    if (cached) {
      const canShareCached =
        typeof navigator.canShare === "function" ? navigator.canShare({ files: [cached] }) : true;
      if (canShareCached) {
        try {
          await navigator.share({ files: [cached] });
          preparedShareFiles.delete(src);
          return "shared";
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            return "shared";
          }
          preparedShareFiles.delete(src);
        }
      }
    }
  }

  const res = await fetch(src, { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const mime = inferMediaMime(filename, blob.type);

  if (canUseWebShare) {
    const file = new File([blob], filename, { type: mime });
    const canShareFiles =
      typeof navigator.canShare === "function" ? navigator.canShare({ files: [file] }) : true;
    if (canShareFiles) {
      try {
        // Omit `title` / `text` so iOS Share Sheet "Kopieren" copies the actual
        // image/video/file binary instead of falling back to the filename text.
        await navigator.share({ files: [file] });
        return "shared";
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return "shared";
        }
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          // User gesture expired while fetching a larger video/file on iOS Safari.
          // Cache the File in RAM so the follow-up tap opens the native Share Sheet immediately.
          setPreparedShareFile(src, file);
          return "needs_tap";
        }
      }
    }
  }

  // iPhone/iPad (also as a home-screen app) ignore <a download> on blob URLs: open the file itself.
  const iosLike =
    typeof navigator !== "undefined" &&
    (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  if (iosLike) {
    window.open(src, "_blank", "noopener");
    return "fallback";
  }

  // Desktop / fallback: trigger in-memory Blob download without navigating away
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  }
  return "fallback";
}

/** Text file reader inside the app: formatted for .md, with copy and share. */
export const TextFileViewer: React.FC<{ filename: string; text: string; onClose: () => void }> = ({
  filename,
  text,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  return (
    <Sheet open onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {filename}
        </h2>
        <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Kopiert" : "Kopieren"}
        </button>
        {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
          <button
            type="button"
            className="btn sm"
            onClick={() => void navigator.share({ title: filename, text }).catch(() => undefined)}
          >
            <Share2 size={14} /> Teilen
          </button>
        )}
      </div>
      {/\.md$/i.test(filename) ? (
        <SafeMarkdown text={text} />
      ) : (
        <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "0.82rem", margin: 0 }}>{text}</pre>
      )}
    </Sheet>
  );
};

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

const SILENT_AUDIO_DATA_URI =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

/**
 * iOS-safe inline audio player: primes the `<audio>` element synchronously on user tap,
 * fetches authenticated media with `credentials: "same-origin"` into a local Blob URL
 * (bypassing iOS WKWebView CoreMedia cookie isolation), and holds a ref-counted
 * `"playback"` audioSession lock during playback so it works even in Silent Mode.
 */
const AudioMediaPlayer: React.FC<{
  src: string;
  filename: string;
  shareBusy: boolean;
  onShare: () => void;
}> = ({ src, filename, shareBusy, onShare }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const releaseSessionRef = useRef<(() => void) | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);

  const acquireSession = () => {
    if (!releaseSessionRef.current) {
      releaseSessionRef.current = acquirePlaybackAudioSession();
    }
  };
  const releaseSession = () => {
    if (releaseSessionRef.current) {
      const fn = releaseSessionRef.current;
      releaseSessionRef.current = null;
      fn();
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
        audioRef.current.load();
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      releaseSession();
    };
  }, [src]);

  const handleTogglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setErrorText(null);

    if (playing) {
      audio.pause();
      setPlaying(false);
      releaseSession();
      return;
    }

    try {
      acquireSession();
      if (!blobUrlRef.current) {
        // Synchronously unlock the HTMLAudioElement inside the user gesture before async fetch
        audio.src = SILENT_AUDIO_DATA_URI;
        void audio.play().catch(() => undefined);
        setLoading(true);
        const res = await fetch(src, { credentials: "same-origin" });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const blob = await res.blob();
        if (!mountedRef.current) {
          releaseSession();
          return;
        }
        const url = URL.createObjectURL(blob);
        blobUrlRef.current = url;
        audio.src = url;
      }
      await audio.play();
      if (mountedRef.current) setPlaying(true);
    } catch {
      if (mountedRef.current) {
        setPlaying(false);
        setErrorText("Audio konnte nicht abgespielt werden.");
      }
      releaseSession();
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    const next = Number(e.target.value);
    if (!audio || !Number.isFinite(next)) return;
    audio.currentTime = next;
    setCurrentTime(next);
  };

  return (
    <div className="md-media-audio-card">
      <div className="md-media-audio-head">
        <Volume2 size={15} style={{ flexShrink: 0 }} />
        <span className="md-media-file-name">{filename}</span>
        <button
          type="button"
          className="md-media-dl-link"
          disabled={shareBusy}
          aria-label={`${filename} teilen oder sichern`}
          onClick={onShare}
        >
          <Share2 size={14} />
        </button>
      </div>
      <div className="md-audio-controls">
        <button
          type="button"
          className="md-audio-play-btn"
          disabled={loading}
          aria-label={playing ? `${filename} pausieren` : `${filename} abspielen`}
          onClick={() => void handleTogglePlay()}
        >
          {playing ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: 1 }} />}
        </button>
        <input
          type="range"
          className="md-audio-range"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.1}
          value={Math.min(currentTime, duration > 0 ? duration : 1)}
          disabled={duration <= 0}
          aria-label="Wiedergabeposition"
          onChange={handleSeek}
        />
        <span className="md-audio-time">
          {loading
            ? "…"
            : duration > 0
              ? `${formatAudioTime(currentTime)} / ${formatAudioTime(duration)}`
              : "0:00"}
        </span>
      </div>
      {errorText && <div className="md-audio-error">{errorText}</div>}
      <audio
        ref={audioRef}
        preload="none"
        playsInline
        onPlay={acquireSession}
        onLoadedMetadata={(e) => {
          if (!blobUrlRef.current) return;
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          if (blobUrlRef.current) setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          // The silent clip that unlocks iOS audio ends at once: the real file still needs the audio session.
          if (!blobUrlRef.current) return;
          setPlaying(false);
          setCurrentTime(0);
          releaseSession();
        }}
        onPause={() => {
          if (!blobUrlRef.current) return;
          setPlaying(false);
          releaseSession();
        }}
      />
    </div>
  );
};

/**
 * iOS-safe inline video player: starts with direct byte-range streaming and automatically
 * falls back to an authenticated Blob URL if iOS Home-Screen PWA CoreMedia rejects cookies (401).
 */
const VideoMediaPlayer: React.FC<{
  src: string;
  filename: string;
  shareBusy: boolean;
  shareReady?: boolean;
  onShare: () => void;
}> = ({ src, filename, shareBusy, shareReady, onShare }) => {
  const [resolvedSrc, setResolvedSrc] = useState(src);
  const [fallbackTried, setFallbackTried] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const releaseSessionRef = useRef<(() => void) | null>(null);

  const acquireSession = () => {
    if (!releaseSessionRef.current) {
      releaseSessionRef.current = acquirePlaybackAudioSession();
    }
  };
  const releaseSession = () => {
    if (releaseSessionRef.current) {
      const fn = releaseSessionRef.current;
      releaseSessionRef.current = null;
      fn();
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    setResolvedSrc(src);
    setFallbackTried(false);
    return () => {
      mountedRef.current = false;
      if (videoRef.current) {
        try {
          videoRef.current.pause();
          videoRef.current.removeAttribute("src");
          videoRef.current.load();
        } catch {
          // ignore
        }
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      releaseSession();
    };
  }, [src]);

  const handleVideoError = () => {
    if (fallbackTried) return;
    setFallbackTried(true);
    void fetch(src, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || !mountedRef.current) return;
        const url = URL.createObjectURL(blob);
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = url;
        setResolvedSrc(url);
      })
      .catch(() => undefined);
  };

  return (
    <div className="md-media-video-wrap">
      <video
        ref={videoRef}
        controls
        playsInline
        preload="metadata"
        src={resolvedSrc}
        className="md-media-video"
        onError={handleVideoError}
        onPlay={acquireSession}
        onPause={releaseSession}
        onEnded={releaseSession}
      />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "6px 10px",
          background: "rgba(12, 14, 19, 0.72)",
          borderTop: "1px solid var(--border-subtle)",
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: "0.76rem",
            color: "var(--text-secondary)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {filename}
        </span>
        <button
          type="button"
          className={`btn sm${shareReady ? " primary" : ""}`}
          style={{ flexShrink: 0, whiteSpace: "nowrap" }}
          disabled={shareBusy}
          onClick={onShare}
        >
          <Share2 size={13} /> {shareBusy ? "Lädt…" : shareReady ? "Bereit · Jetzt teilen" : "Teilen / Sichern"}
        </button>
      </div>
    </div>
  );
};

const LocalMediaBlock: React.FC<{
  item: ExtractedLocalMedia;
  onZoom: (img: ExtractedWebImage) => void;
}> = ({ item, onZoom }) => {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shareReady, setShareReady] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [viewerText, setViewerText] = useState<string | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const isTextFile = item.kind === "file" && /\.(md|txt|csv|json)$/i.test(item.filename);
  const isPdf = item.kind === "file" && /\.pdf$/i.test(item.filename);

  const handleAction = async () => {
    if (busy) return;
    if (isPdf) {
      setPdfOpen(true);
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      if (isTextFile) {
        const res = await fetch(item.src, { credentials: "same-origin" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setViewerText(await res.text());
      } else {
        const result = await shareOrSaveLocalMedia(item.src, item.filename);
        setShareReady(result === "needs_tap");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setActionError(
        /403|404/.test(msg) ? "Datei nicht gefunden oder nicht freigegeben" : "Datei konnte nicht geladen werden"
      );
    } finally {
      setBusy(false);
    }
  };

  if (item.kind === "image") {
    if (failed) {
      return (
        <button
          type="button"
          className="md-media-file-card"
          disabled={busy}
          onClick={() => void handleAction()}
        >
          <ImageIcon size={18} />
          <div className="md-media-file-info">
            <span className="md-media-file-name">{item.filename}</span>
            <span className="md-media-file-sub">
              {busy ? "Wird geladen…" : "Bild teilen / sichern"}
            </span>
          </div>
          <Share2 size={16} />
        </button>
      );
    }
    return (
      <div className="md-media-image-wrap">
        <button
          type="button"
          className="md-media-image-btn"
          aria-label={`Bild vergrößern: ${item.alt}`}
          onClick={() =>
            onZoom({
              src: item.src,
              alt: item.alt,
              host: "",
              isLocalMedia: true,
              downloadUrl: item.downloadUrl,
            })
          }
        >
          <img
            src={item.src}
            alt={item.alt}
            className="md-media-image"
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
          />
        </button>
      </div>
    );
  }

  if (item.kind === "audio") {
    return (
      <AudioMediaPlayer
        src={item.src}
        filename={item.filename}
        shareBusy={busy}
        onShare={() => void handleAction()}
      />
    );
  }

  if (item.kind === "video") {
    return (
      <VideoMediaPlayer
        src={item.src}
        filename={item.filename}
        shareBusy={busy}
        shareReady={shareReady}
        onShare={() => void handleAction()}
      />
    );
  }

  return (
    <>
      <button
        type="button"
        className="md-media-file-card"
        disabled={busy}
        onClick={() => void handleAction()}
      >
        <FileText size={18} />
        <div className="md-media-file-info">
          <span className="md-media-file-name">{item.filename}</span>
          <span className="md-media-file-sub" style={actionError ? { color: "var(--status-err)" } : undefined}>
            {busy ? "Wird geladen…" : actionError ? actionError : isTextFile || isPdf ? "Antippen zum Lesen" : "Datei teilen / sichern"}
          </span>
        </div>
        {isTextFile || isPdf ? <FileText size={16} /> : <Download size={16} />}
      </button>
      {viewerText !== null && (
        <TextFileViewer filename={item.filename} text={viewerText} onClose={() => setViewerText(null)} />
      )}
      {pdfOpen && (
        <Suspense fallback={null}>
          <PdfViewer
            src={item.src}
            filename={item.filename}
            onClose={() => setPdfOpen(false)}
            onShare={() => void shareOrSaveLocalMedia(item.src, item.filename).catch(() => undefined)}
          />
        </Suspense>
      )}
    </>
  );
};

/**
 * Copies the actual image binary directly into the system clipboard (preserving
 * iOS Safari user-gesture activation by passing the PNG Blob promise directly
 * into ClipboardItem).
 */
export async function copyImageToClipboard(src: string): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    return false;
  }

  const pngBlobPromise = fetch(src, { credentials: "same-origin" })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (blob.type === "image/png") return blob;
      // Convert JPEG/WebP to PNG in-browser so iOS/Chromium ClipboardItem accepts it
      const bitmapUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = bitmapUrl;
        });
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        try {
          const ctx = canvas.getContext("2d");
          if (!ctx) return blob;
          ctx.drawImage(img, 0, 0);
          const png = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), "image/png")
          );
          return png || blob;
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      } finally {
        URL.revokeObjectURL(bitmapUrl);
      }
    });

  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlobPromise })]);
    return true;
  } catch {
    return false;
  }
}

const SafeMarkdownInner: React.FC<SafeMarkdownProps> = ({ text, leadingCards, leadingHrefs, onBuyLink, buyDisabled }) => {
  const [lightboxImg, setLightboxImg] = useState<ExtractedWebImage | null>(null);
  const lightboxRef = useRef<HTMLDivElement | null>(null);
  useModalDialog(!!lightboxImg, () => setLightboxImg(null), lightboxRef);
  const [lightboxBusy, setLightboxBusy] = useState(false);
  const [lightboxCopied, setLightboxCopied] = useState(false);

  const { cleanedText, images, localMedia } = useMemo(() => {
    const local = extractLocalMediaAttachments(text);
    const web = extractWebSearchImages(local.cleanedText);
    return {
      cleanedText: web.cleanedText,
      images: web.images,
      localMedia: local.media,
    };
  }, [text]);

  if (!text) return null;

  // Split out fenced code blocks first
  const segments = cleanedText ? cleanedText.split(/(```[\s\S]*?```)/g) : [];
  const blocks: React.ReactNode[] = [];
  let leadingUsed = false;

  segments.forEach((segment, segIdx) => {
    if (!segment) return;

    if (segment.startsWith("```") && segment.endsWith("```")) {
      const inner = segment.slice(3, -3).replace(/^\w*\r?\n/, "");
      blocks.push(
        <pre key={`code-${segIdx}`}>
          <code>{inner}</code>
        </pre>
      );
      return;
    }

    const lines = segment.split(/\r?\n/);
    let listItems: string[] = [];
    let orderedItems: string[] = [];
    let paraLines: string[] = [];

    const isTableSeparator = (line: string): boolean =>
      /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);

    const parseTableRow = (line: string): string[] => {
      const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
      return trimmed.split("|").map((cell) => cell.trim());
    };

    const flushPara = (key: string) => {
      if (paraLines.length === 0) return;
      const content = paraLines.join("\n");
      paraLines = [];
      blocks.push(
        <p key={key}>
          {content.split("\n").map((ln, i) => (
            <React.Fragment key={i}>
              {i > 0 && <br />}
              {renderInline(ln, `${key}-${i}`)}
            </React.Fragment>
          ))}
        </p>
      );
    };

    const flushList = (key: string) => {
      if (listItems.length === 0) return;
      const items = [...listItems];
      listItems = [];
      const cards = parseLinkList(items);
      if (cards) {
        blocks.push(
          <LinkCardCarousel
            key={key}
            items={cards}
            leading={leadingUsed ? undefined : leadingCards}
            leadingHrefs={leadingUsed ? undefined : leadingHrefs}
            onBuy={onBuyLink}
            buyDisabled={buyDisabled}
          />
        );
        leadingUsed = true;
        return;
      }
      blocks.push(
        <ul key={key}>
          {items.map((item, i) => (
            <li key={i}>{renderInline(item, `${key}-li-${i}`)}</li>
          ))}
        </ul>
      );
    };

    const flushOrderedList = (key: string) => {
      if (orderedItems.length === 0) return;
      const items = [...orderedItems];
      orderedItems = [];
      const cards = parseLinkList(items);
      if (cards) {
        blocks.push(
          <LinkCardCarousel
            key={key}
            items={cards}
            leading={leadingUsed ? undefined : leadingCards}
            leadingHrefs={leadingUsed ? undefined : leadingHrefs}
            onBuy={onBuyLink}
            buyDisabled={buyDisabled}
          />
        );
        leadingUsed = true;
        return;
      }
      blocks.push(
        <ol key={key}>
          {items.map((item, i) => (
            <li key={i}>{renderInline(item, `${key}-oli-${i}`)}</li>
          ))}
        </ol>
      );
    };

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      const nextLine = lineIdx + 1 < lines.length ? lines[lineIdx + 1] : "";

      // Markdown pipe table: header row + |---|---| separator + body rows
      if (line.includes("|") && isTableSeparator(nextLine)) {
        flushList(`ul-${segIdx}-${lineIdx}`);
        flushOrderedList(`ol-${segIdx}-${lineIdx}`);
        flushPara(`p-${segIdx}-${lineIdx}`);
        const headers = parseTableRow(line);
        const bodyRows: string[][] = [];
        lineIdx += 2;
        while (
          lineIdx < lines.length &&
          lines[lineIdx].trim() !== "" &&
          lines[lineIdx].includes("|")
        ) {
          bodyRows.push(parseTableRow(lines[lineIdx]));
          lineIdx++;
        }
        lineIdx--; // compensate for loop increment
        blocks.push(
          <div key={`tbl-${segIdx}-${lineIdx}`} className="md-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  {headers.map((h, hIdx) => (
                    <th key={hIdx}>{renderInline(h, `th-${segIdx}-${lineIdx}-${hIdx}`)}</th>
                  ))}
                </tr>
              </thead>
              {bodyRows.length > 0 && (
                <tbody>
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {headers.map((_h, cIdx) => (
                        <td key={cIdx}>
                          {renderInline(row[cIdx] || "", `td-${segIdx}-${lineIdx}-${rIdx}-${cIdx}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        );
        continue;
      }

      const headingMatch = line.match(/^\s*(#{1,4})\s+(.+)$/);
      const bulletMatch = line.match(/^\s*[-*•]\s+(.*)$/);
      const orderedMatch = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (headingMatch) {
        flushList(`ul-${segIdx}-${lineIdx}`);
        flushOrderedList(`ol-${segIdx}-${lineIdx}`);
        flushPara(`p-${segIdx}-${lineIdx}`);
        const level = headingMatch[1].length;
        const HeadingTag = level <= 2 ? "h3" : "h4";
        blocks.push(
          <HeadingTag key={`h-${segIdx}-${lineIdx}`} className="md-heading">
            {renderInline(headingMatch[2].trim(), `h-${segIdx}-${lineIdx}`)}
          </HeadingTag>
        );
      } else if (bulletMatch) {
        flushOrderedList(`ol-${segIdx}-${lineIdx}`);
        flushPara(`p-${segIdx}-${lineIdx}`);
        listItems.push(bulletMatch[1]);
      } else if (orderedMatch) {
        flushList(`ul-${segIdx}-${lineIdx}`);
        flushPara(`p-${segIdx}-${lineIdx}`);
        orderedItems.push(orderedMatch[1]);
      } else if (/^\s{2,}\S/.test(line) && (listItems.length > 0 || orderedItems.length > 0)) {
        // an indented line belongs to the list item above it (e.g. the shop link under a result)
        if (orderedItems.length > 0 && listItems.length === 0) orderedItems[orderedItems.length - 1] += `\n${line.trim()}`;
        else listItems[listItems.length - 1] += `\n${line.trim()}`;
      } else if (line.trim() === "") {
        // A "loose" list (blank lines between items) is still one list: look at the next non-empty line.
        let next = lineIdx + 1;
        while (next < lines.length && lines[next].trim() === "") next++;
        const nextLineText = next < lines.length ? lines[next] : "";
        if (
          (listItems.length > 0 && /^\s*[-*•]\s+/.test(nextLineText)) ||
          (orderedItems.length > 0 && /^\s*\d+[.)]\s+/.test(nextLineText))
        ) {
          continue;
        }
        flushList(`ul-${segIdx}-${lineIdx}`);
        flushOrderedList(`ol-${segIdx}-${lineIdx}`);
        flushPara(`p-${segIdx}-${lineIdx}`);
      } else {
        flushList(`ul-${segIdx}-${lineIdx}`);
        flushOrderedList(`ol-${segIdx}-${lineIdx}`);
        paraLines.push(line);
      }
    }

    flushList(`ul-${segIdx}-end`);
    flushOrderedList(`ol-${segIdx}-end`);
    flushPara(`p-${segIdx}-end`);
  });

  return (
    <div className="md-body">
      {blocks}

      {localMedia.length > 0 && (
        <div className="md-local-media-list" aria-label="Erstellte Medien">
          {localMedia.map((item) => (
            <LocalMediaBlock key={item.path} item={item} onZoom={setLightboxImg} />
          ))}
        </div>
      )}

      {images.length > 0 && (
        <div
          className={`md-image-carousel ${images.length === 1 ? "single" : ""}`}
          aria-label="Bilder aus der Websuche"
        >
          {images.map((item) => (
            <WebImageCard key={item.src} item={item} onZoom={setLightboxImg} />
          ))}
        </div>
      )}

      {lightboxImg &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={lightboxRef}
            className="image-lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImg.alt}
            onClick={() => setLightboxImg(null)}
          >
            <div className="image-lightbox-content" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="icon-btn image-lightbox-close"
                aria-label="Schließen"
                onClick={() => setLightboxImg(null)}
              >
                <X size={20} />
              </button>
              <img
                src={lightboxImg.src}
                alt={lightboxImg.alt}
                className="image-lightbox-img"
                referrerPolicy="no-referrer"
              />
              <div className="image-lightbox-footer">
                <span className="image-lightbox-caption">{lightboxImg.alt}</span>
                {lightboxImg.isLocalMedia ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={async () => {
                        const ok = await copyImageToClipboard(lightboxImg.src);
                        if (ok) {
                          setLightboxCopied(true);
                          setTimeout(() => setLightboxCopied(false), 1800);
                        }
                      }}
                    >
                      {lightboxCopied ? <Check size={14} /> : <Copy size={14} />}
                      {lightboxCopied ? "Kopiert" : "Kopieren"}
                    </button>
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={lightboxBusy}
                      onClick={async () => {
                        if (lightboxBusy) return;
                        setLightboxBusy(true);
                        try {
                          await shareOrSaveLocalMedia(lightboxImg.src, lightboxImg.alt);
                        } catch {
                          // ignore
                        } finally {
                          setLightboxBusy(false);
                        }
                      }}
                    >
                      <Share2 size={14} /> {lightboxBusy ? "Lädt…" : "Teilen / Sichern"}
                    </button>
                  </div>
                ) : (
                  <a
                    href={lightboxImg.href || lightboxImg.src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn sm primary"
                  >
                    <ExternalLink size={14} /> Quelle öffnen
                  </a>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

function sameStringArray(a?: string[], b?: string[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export const SafeMarkdown = React.memo(SafeMarkdownInner, (prev, next) => {
  return (
    prev.text === next.text &&
    prev.buyDisabled === next.buyDisabled &&
    prev.leadingCards === next.leadingCards &&
    sameStringArray(prev.leadingHrefs, next.leadingHrefs)
  );
});
