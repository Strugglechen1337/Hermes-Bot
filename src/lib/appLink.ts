import { isImageOwner } from "../../shared/imageStyles";

/** What a link into the app asks for: the address it was started with, or a tapped notification. */
export type AppLink =
  | { to: "room"; room: string }
  | { to: "bot"; bot: string; session: string | null }
  /** The picture window; `job` names pictures that may have been asked for on another device. */
  | { to: "pictures"; owner: string; job: string | null; style: string }
  | { to: "page"; page: "feed" | "routines" };

/** Null when the link names nothing in particular. */
export function readAppLink(url: string): AppLink | null {
  const params = new URL(url, "http://app").searchParams;
  const get = (key: string) => params.get(key)?.trim() || null;
  const room = get("room");
  if (room) return { to: "room", room };
  const bot = get("bot");
  if (bot) return { to: "bot", bot, session: get("session") };
  const owner = get("image");
  if (owner && isImageOwner(owner)) {
    const job = get("job");
    return { to: "pictures", owner, job: job && /^[0-9a-f]{16}$/.test(job) ? job : null, style: get("style") ?? "" };
  }
  const page = get("tab");
  return page === "feed" || page === "routines" ? { to: "page", page } : null;
}
