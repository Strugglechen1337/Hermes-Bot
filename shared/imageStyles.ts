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

export const OWN_STYLE = "own";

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
      "fictional adult woman (clearly over 21) in a stylish bikini on a sunny beach, tasteful glamour photo look, friendly smile, not a real person, always clearly an adult whatever the description says",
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
  // No style of its own: only what the user typed counts, see `buildImagePrompt`.
  { id: OWN_STYLE, label: "Eigener", kinds: ["avatar", "group", "background"], prompt: "" },
];

export function stylesFor(kind: ImageKind): ImageStyle[] {
  return IMAGE_STYLES.filter((s) => s.kinds.includes(kind));
}

/** Longest free text: the own style has nothing but this text, so it may say more. */
export const maxSubject = (styleId: string): number => (styleId === OWN_STYLE ? 500 : 120);

/** Free text from the user ends up in a prompt, so keep it short and plain. */
export function cleanSubject(raw: unknown, max = 120): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const HAIR_COLOURS = ["black", "dark brown", "chestnut", "copper red", "strawberry blonde", "golden blonde", "platinum blonde", "auburn"];
const HAIR_STYLES = ["short and tousled", "straight and shoulder-length", "long and wavy", "curly and full", "a sleek bob", "braided", "tied back", "a pixie cut"];
const MEN_HAIR_STYLES = ["short and tousled", "a neat side parting", "curly on top with short sides", "a buzz cut", "slicked back", "chin-length and wavy", "tied back in a bun", "short and straight"];
const SKIN = ["fair freckled", "fair", "light olive", "golden tan", "warm brown", "deep brown", "very dark"];
const EYES = ["brown", "green", "blue", "grey", "hazel", "amber"];
const FACES = ["oval with high cheekbones", "heart-shaped with dimples", "angular with a defined jaw", "long and narrow", "square with a strong chin", "diamond-shaped with a pointed chin"];
const NOSES = ["a small upturned nose", "a straight narrow nose", "a slightly curved nose", "a broad soft nose", "a long elegant nose"];
const LIPS = ["full lips", "thin lips", "a wide smile", "a small mouth with a cupid's bow", "a slightly crooked smile"];
const BROWS = ["thick straight brows", "thin arched brows", "soft rounded brows", "bold angled brows"];
const MARKS = ["a beauty mark on the cheek", "freckles across the nose", "deep-set eyes", "wide-set eyes", "almond-shaped eyes", "large round eyes"];
const AGES = ["mid twenties", "early thirties", "late thirties", "mid forties", "early fifties"];
const BEARDS = ["clean-shaven", "light stubble", "a short full beard", "a moustache"];

/**
 * `count` different looks, thrown anew every time. Without them an image model keeps painting the same average person.
 * Within one round no hair colour or face comes twice. Women are always slim and in their mid twenties (the user's wish);
 * where the style leaves open who is shown, the thrown age is for men.
 */
export function randomLooks(styleId: string, count: number, random: () => number = Math.random): string[] {
  const deal = (list: string[]) => {
    const cards = [...list];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return (i: number) => cards[i % cards.length];
  };
  const men = styleId === "men";
  const women = styleId === "women-bikini";
  const colour = deal(HAIR_COLOURS), hair = deal(men ? MEN_HAIR_STYLES : HAIR_STYLES), skin = deal(SKIN);
  const eyes = deal(EYES), face = deal(FACES), nose = deal(NOSES), lips = deal(LIPS), brows = deal(BROWS), mark = deal(MARKS), age = deal(AGES), beard = deal(BEARDS);
  const years = (i: number) => (women ? "mid twenties, slim figure" : men ? age(i) : `${age(i)} for a man or mid twenties with a slim figure for a woman`);
  return Array.from({ length: count }, (_, i) =>
    `${colour(i)} hair (${hair(i)}), ${skin(i)} skin, ${eyes(i)} eyes, face ${face(i)}, ${nose(i)}, ${lips(i)}, ${brows(i)}, ${mark(i)}, age ${years(i)}${men ? `, ${beard(i)}` : ""}`
  );
}

/**
 * The instruction a bot gets. It names the tool, the format and the exact reply we parse, so the
 * answer is a single `MEDIA:<path>` line.
 */
export function buildImagePrompt(kind: ImageKind, styleId: string, subject: string, variant: number, look = ""): string | null {
  const style = IMAGE_STYLES.find((s) => s.id === styleId && s.kinds.includes(kind));
  if (!style) return null;
  const s = cleanSubject(subject, maxSubject(styleId));
  const aspect = kind === "background" ? "portrait" : "square";
  const answer =
    "Reply with nothing but the line MEDIA:<absolute path of the created file>. If the tool refuses, reply with one short sentence why.";
  if (styleId === OWN_STYLE) {
    if (!s) return null;
    return (
      `Use the image_generate tool exactly once with aspect_ratio="${aspect}". Pass on this description as it is, and add no style, person, ` +
      `look or mood of your own: "${s.replace(/"/g, "'")}". Only if it shows a person in swimwear, add that they are clearly an adult. ${answer}`
    );
  }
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
  // Only profile pictures show one person; the user's own words come first.
  const person =
    kind === "avatar" && look
      ? `If it shows a person, give them exactly this look and pass it on to the tool: ${look}.${
          s ? " Where the character description says something else, the description wins." : ""
        } The face must be clearly recognisable as a different person than in any earlier picture. `
      : "";
  return (
    `Use the image_generate tool exactly once with aspect_ratio="${aspect}" to create ${what}. Style: ${style.prompt}. ${person}${variation} ` +
    answer
  );
}
