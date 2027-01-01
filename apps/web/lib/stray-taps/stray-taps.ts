// Longer than the gap between the two taps of a double tap.
const GUARD_MS = 500;
// mousedown too, so a stray tap can't focus a field and raise the keyboard.
const EVENTS = ["mousedown", "click"] as const;

// What a first tap puts away uncovers something else, and the second of a double tap would press it: LEAVE under a
// whisper, REVEAL where SAVE stood. For a moment taps press nothing, except the X-Card, which is never taken away.
// Leaving the table also uses it, so that a double tap asks and does not answer.
export function swallowStrayTaps() {
  const swallow = (e: Event) => {
    if (e.target instanceof Element && e.target.closest(".xcard-touch")) return;
    e.preventDefault();
    e.stopPropagation();
  };
  for (const type of EVENTS) window.addEventListener(type, swallow, true);
  setTimeout(() => {
    for (const type of EVENTS) window.removeEventListener(type, swallow, true);
  }, GUARD_MS);
}
