/**
 * A ref callback that brings what just appeared into view: a refusal, a section opened from the foot of the screen.
 * Stable, so React calls it only when the element mounts. Centred, since an edge would sit under a sticky bar. The braces
 * matter: a browser may answer with a promise, which React would take for a clean-up.
 */
export const bringIntoView = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: "center" });
};
