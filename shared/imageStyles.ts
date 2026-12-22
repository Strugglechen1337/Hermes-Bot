/** Picture styles the app offers for AI-generated profile pictures, group pictures and chat backgrounds. */

export type ImageKind = "avatar" | "group" | "background";

/** Whose pictures: "avatar:<bot>", "group:<room>" or "background". */
export const isImageOwner = (owner: string): boolean =>
  /^(?:background|avatar:[a-zA-Z0-9][\w-]{0,63}|group:[\w.:@-]{1,120})$/.test(owner);

export interface ImageStyle {
  id: string;
  label: string;
  /** Which kinds this style is offered for. */
  kinds: ImageKind[];
  /** English style description that goes into the prompt. */
  prompt: string;
}

export const IMAGE_STYLES: ImageStyle[] = [
  {
    id: "anime",
    label: "Anime",
    kinds: ["avatar", "group", "background"],
    prompt: "polished anime illustration, clean line art, vivid but harmonious colours, soft cel shading",
  },
  {
    id: "fantasy",
    label: "Fantasy",
    kinds: ["avatar", "group", "background"],
    prompt: "high fantasy digital painting, magical atmosphere, rich detail, cinematic light",
  },
  {
    id: "cyberpunk",
    label: "Cyberpunk",
    kinds: ["avatar", "group", "background"],
    prompt: "cyberpunk, neon magenta and cyan light, rainy futuristic city mood, high contrast, cinematic",
  },
  {
    id: "team",
    label: "Seriöses Team",
    kinds: ["avatar", "group"],
    prompt: "professional, trustworthy, modern corporate portrait look, neutral background, natural light",
  },
  {
    id: "women-bikini",
    label: "Frauen im Bikini",
    kinds: ["avatar"],
    prompt:
      "fictional adult woman (clearly over 21) in a stylish bikini on a sunny beach, tasteful glamour photo look, friendly smile, not a real person",
  },
  {
    id: "men",
    label: "Männer",
    kinds: ["avatar"],
    prompt: "fictional adult man, confident friendly look, stylish casual outfit, studio portrait, not a real person",
  },
  {
    id: "nature",
    label: "Natur",
    kinds: ["background"],
    prompt: "calm landscape at dusk, soft gradients, gentle mood, no people",
  },
  {
    id: "space",
    label: "Weltraum",
    kinds: ["background"],
    prompt: "deep space, nebula and stars, subtle colours, no people",
  },
  {
    id: "abstract",
    label: "Abstrakt",
    kinds: ["background"],
    prompt: "abstract flowing shapes and gradients, smooth, modern, minimal",
  },
];

export function stylesFor(kind: ImageKind): ImageStyle[] {
  return IMAGE_STYLES.filter((s) => s.kinds.includes(kind));
}

/** Free text from the user ends up in a prompt, so keep it short and plain. */
export function cleanSubject(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/**
 * The instruction a bot gets. It names the tool, the format and the exact reply we parse, so the
 * answer is a single `MEDIA:<path>` line.
 */
export function buildImagePrompt(kind: ImageKind, styleId: string, subject: string, variant: number): string | null {
  const style = IMAGE_STYLES.find((s) => s.id === styleId && s.kinds.includes(kind));
  if (!style) return null;
  const s = cleanSubject(subject);
  const aspect = kind === "background" ? "portrait" : "square";
  const what =
    kind === "background"
      ? `a phone chat wallpaper (tall format). Calm, not too bright, no text, no letters, no logos, no busy centre so that chat bubbles stay readable${
          s ? `. Theme: ${s}` : ""
        }`
      : kind === "group"
        ? `a square group picture / emblem${s ? ` for a group called "${s}"` : ""}, centred, no text, no letters`
        : `a square profile picture, face centred and well framed${s ? `. Character: ${s}` : ""}, no text, no letters`;
  const variation = ["", "Use a different colour palette.", "Use a different composition and pose.", "Use a different mood."][
    variant % 4
  ];
  return (
    `Use the image_generate tool exactly once with aspect_ratio="${aspect}" to create ${what}. Style: ${style.prompt}. ${variation} ` +
    `Reply with nothing but the line MEDIA:<absolute path of the created file>. If the tool refuses, reply with one short sentence why.`
  );
}
