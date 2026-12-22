/**
 * A folded iPhone Duo keeps camera, clock and battery in a strip at the right edge and reports the whole strip
 * as unsafe, although only its top is taken. The class `side-rail` marks such a screen (one side reserved, the
 * other not; a normal phone in landscape reserves both), so that styles can use the free part below the clock.
 */
const RAIL_MIN_PX = 48;

/** Down to here the clock and the battery reach. */
export const RAIL_CLOCK_BOTTOM_PX = 164;

export function watchSideRail(root: HTMLElement = document.documentElement): () => void {
  if (typeof ResizeObserver === "undefined") return () => undefined;
  // As wide as the strip: folding or turning the phone changes its size, so nothing has to be polled.
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:fixed;top:0;left:0;height:1px;visibility:hidden;pointer-events:none;width:calc(var(--safe-right) - var(--safe-left))";
  document.body.append(probe);
  const update = () => root.classList.toggle("side-rail", probe.offsetWidth >= RAIL_MIN_PX);
  const observer = new ResizeObserver(update);
  observer.observe(probe);
  update();
  return () => {
    observer.disconnect();
    probe.remove();
    root.classList.remove("side-rail");
  };
}
