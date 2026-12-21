import React, { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";

export interface LinkItem {
  title: string;
  href: string;
  note: string;
  price: string | null;
}

/**
 * A list item with a markdown link. Two shapes are common:
 *  - `[Babydoll](https://shop/p/1) – elegant, ab 19,99 €`   (link first)
 *  - `**Babydoll** – elegant, 19,99 €` + a line `[Bei Shop ansehen](https://shop/p/1)` (link on its own line)
 * The title is the link text (link first) or the bold/leading words, the note is the rest without the link,
 * and a price like `19,99 €` is pulled out as a badge.
 */
export function parseLinkItem(item: string): LinkItem | null {
  const link = item.match(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/);
  if (!link) return null;
  const href = link[2].trim();
  const before = item.slice(0, link.index ?? 0);
  const linkFirst = before.replace(/^[\s*_]+/, "") === "";
  let title: string;
  let rest: string;
  if (linkFirst) {
    title = link[1].trim();
    rest = item.slice((link.index ?? 0) + link[0].length);
  } else {
    const body = item.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, " ").replace(/\s+/g, " ").trim();
    const bold = body.match(/^(?:\*\*|__)(.+?)(?:\*\*|__)\s*(.*)$/);
    if (bold) {
      title = bold[1].trim();
      rest = bold[2];
    } else {
      const cut = body.search(/\s[–—-]\s|:\s/);
      title = (cut > 0 ? body.slice(0, cut) : link[1]).trim().slice(0, 90);
      rest = cut > 0 ? body.slice(cut) : "";
    }
  }
  const note = rest.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "").replace(/^[\s–—:,*_-]+/, "").replace(/\s+/g, " ").trim();
  if (!title) return null;
  const price = `${title} ${note}`.match(/\d{1,5}(?:[.,]\d{2})?\s?(?:€|EUR)(?![\w])|(?:€|EUR)\s?\d{1,5}(?:[.,]\d{2})?/i)?.[0] ?? null;
  return { title, href, note, price: price ? price.trim() : null };
}

/** 2–12 items that all start with a link are shown as swipeable cards instead of a bullet list. */
export function parseLinkList(items: string[]): LinkItem[] | null {
  if (items.length < 2 || items.length > 12) return null;
  const parsed = items.map(parseLinkItem);
  if (!parsed.every((p): p is LinkItem => p !== null)) return null;
  // Short "Shop: 238,89 €" price lists stay compact chips; cards are for results that come with a description.
  const described = (p: LinkItem) => p.note.replace(p.price ?? "", "").replace(/[\s*_:.,–—-]+/g, " ").trim().length >= 20;
  return parsed.every(described) ? parsed : null;
}

interface Preview {
  image: string | null;
  title: string | null;
}
const MAX_PREVIEW_CACHE = 200;
const previewCache = new Map<string, Promise<Preview>>();

// At most a few lookups at a time, so a long history does not flood the server or the shops.
const MAX_PARALLEL = 4;
let active = 0;
const waiting: (() => void)[] = [];
function runLimited<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      active += 1;
      job()
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          waiting.shift()?.();
        });
    };
    if (active < MAX_PARALLEL) start();
    else waiting.push(start);
  });
}

function loadPreview(href: string): Promise<Preview> {
  let p = previewCache.get(href);
  if (!p) {
    if (previewCache.size >= MAX_PREVIEW_CACHE) {
      const oldest = previewCache.keys().next().value;
      if (oldest !== undefined) previewCache.delete(oldest);
    }
    p = runLimited(() =>
      fetch(`/api/pocket/link-preview?url=${encodeURIComponent(href)}`, { credentials: "same-origin" })
        .then((r) => {
          if (!r.ok) {
            previewCache.delete(href);
            return { image: null, title: null };
          }
          return r.json() as Promise<Preview>;
        })
        .catch(() => {
          previewCache.delete(href);
          return { image: null, title: null };
        })
    );
    previewCache.set(href, p);
  }
  return p;
}

function hostOf(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

const strip = (s: string) => s.replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");

/** The page picture/title for a link (server-side lookup, cached); `null` until it has loaded. */
export function useLinkPreview(href: string | undefined, enabled = true): Preview | null {
  const [preview, setPreview] = useState<Preview | null>(null);
  useEffect(() => {
    if (!href || !enabled) return;
    let alive = true;
    void loadPreview(href).then((p) => alive && setPreview(p));
    return () => {
      alive = false;
    };
  }, [href, enabled]);
  return preview;
}

const Card: React.FC<{ item: LinkItem; onBuy?: (item: LinkItem) => void; buyDisabled?: boolean }> = ({
  item,
  onBuy,
  buyDisabled,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const preview = useLinkPreview(item.href, near);
  const [imgFailed, setImgFailed] = useState(false);
  const host = hostOf(item.href);

  return (
    <div className="md-product-card" ref={ref}>
      <a className="md-product-link" href={item.href} target="_blank" rel="noopener noreferrer">
        <div className="md-product-img">
          {preview?.image && !imgFailed ? (
            <img src={preview.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setImgFailed(true)} />
          ) : (
            <div className="md-product-img-fallback">
              {host ? (
                <img
                  src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`}
                  alt=""
                  width={32}
                  height={32}
                  referrerPolicy="no-referrer"
                />
              ) : null}
            </div>
          )}
          {item.price && <span className="md-product-price">{item.price}</span>}
        </div>
        <div className="md-product-body">
          <div className="md-product-title">{strip(item.title)}</div>
          {item.note && <div className="md-product-note">{strip(item.note)}</div>}
          <div className="md-product-host">
            {host} <ExternalLink size={11} />
          </div>
        </div>
      </a>
      {onBuy && (
        <button type="button" className="btn sm full md-product-buy" disabled={buyDisabled} onClick={() => onBuy(item)}>
          Jetzt kaufen
        </button>
      )}
    </div>
  );
};

/**
 * `leading` cards (e.g. the bot's own purchase suggestion) stand first; result cards whose link is in
 * `leadingHrefs` are left out because the leading card already is that product.
 */
export const LinkCardCarousel: React.FC<{
  items: LinkItem[];
  leading?: React.ReactNode;
  leadingHrefs?: string[];
  onBuy?: (item: LinkItem) => void;
  buyDisabled?: boolean;
}> = ({ items, leading, leadingHrefs = [], onBuy, buyDisabled }) => (
  <div className="md-product-carousel" aria-label="Ergebnisse">
    {leading}
    {items
      .filter((item) => !leadingHrefs.includes(item.href))
      .map((item, idx) => (
        <Card key={`${item.href}#${idx}`} item={item} onBuy={onBuy} buyDisabled={buyDisabled} />
      ))}
  </div>
);

/** True when the text has a list that renders as result cards (same grouping rules as SafeMarkdown). */
export function containsLinkCardList(text: string): boolean {
  let kind: "ul" | "ol" | null = null;
  let items: string[] = [];
  const flush = () => {
    const found = items.length > 0 && parseLinkList(items) !== null;
    items = [];
    kind = null;
    return found;
  };
  const lines = text.replace(/```[\s\S]*?```/g, "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      const k = ul ? "ul" : "ol";
      if (kind && kind !== k && flush()) return true;
      kind = k;
      items.push((ul || ol)![1]);
    } else if (items.length > 0 && /^\s{2,}\S/.test(line)) {
      items[items.length - 1] += `\n${line.trim()}`;
    } else if (line.trim() === "") {
      let next = i + 1;
      while (next < lines.length && lines[next].trim() === "") next++;
      const nl = next < lines.length ? lines[next] : "";
      const continues = kind === "ul" ? /^\s*[-*•]\s+/.test(nl) : kind === "ol" ? /^\s*\d+[.)]\s+/.test(nl) : false;
      if (!continues && flush()) return true;
    } else if (flush()) {
      return true;
    }
  }
  return flush();
}
