/**
 * The bot whose live browser is (or should be) open. Kept outside the chat component: the chat remounts when the
 * phone is rotated, and the search on Today sets it before the chat even exists.
 */
let openFor: string | null = null;

export function getBrowserOpenFor(): string | null {
  return openFor;
}

export function setBrowserOpenFor(bot: string | null): void {
  openFor = bot;
}
