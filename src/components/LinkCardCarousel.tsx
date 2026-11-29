import React, { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";

export interface LinkItem {
  title: string;
  href: string;
  note: string;
  price: string | null;
}

/**
 * A list item that starts with a markdown link, e.g. `[Babydoll](https://shop/p/1) – elegant, ab 19,99 €`.
 * Everything after the link becomes the card's note; a price like `19,99 €` is pulled out as a badge.
 */
export function parseLinkItem(item: string): LinkItem | null {
  const m = item.match(/^\s*(?:\*\*)?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)(?:\*\*)?\s*(.*)$/s);
  if (!m) return null;
  const note = m[3].replace(/^[\s–—:,-]+/, "").trim();
  const price = `${m[1]} ${note}`.match(/\d{1,5}(?:[.,]\d{2})?\s?(?:€|EUR)(?![\w])|(?:€|EUR)\s?\d{1,5}(?:[.,]\d{2})?/i)?.[0] ?? null;
  return { title: m[1].trim(), href: m[2].trim(), note, price: price ? price.trim() : null };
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
const previewCache = new Map<string, Promise<Preview>>();

function loadPreview(href: string): Promise<Preview> {
  let p = previewCache.get(href);
  if (!p) {
    p = fetch(`/api/pocket/link-preview?url=${encodeURIComponent(href)}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<Preview>) : { image: null, title: null }))
      .catch(() => ({ image: null, title: null }));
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

const Card: React.FC<{ item: LinkItem }> = ({ item }) => {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const host = hostOf(item.href);

  useEffect(() => {
    let alive = true;
    void loadPreview(item.href).then((p) => alive && setPreview(p));
    return () => {
      alive = false;
    };
  }, [item.href]);

  return (
    <a className="md-product-card" href={item.href} target="_blank" rel="noopener noreferrer">
      <div className="md-product-img">
        {preview?.image && !imgFailed ? (
          <img src={preview.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgFailed(true)} />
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
  );
};

export const LinkCardCarousel: React.FC<{ items: LinkItem[] }> = ({ items }) => (
  <div className="md-product-carousel" aria-label="Ergebnisse">
    {items.map((item) => (
      <Card key={item.href} item={item} />
    ))}
  </div>
);
