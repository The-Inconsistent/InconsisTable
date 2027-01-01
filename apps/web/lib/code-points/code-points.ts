// A text box's limit counted in code points, as the api counts it: `maxLength` counts an emoji as two. Like
// `maxLength`, an edit that goes over is cut at the end of what went in, by whole characters as a reader sees them (a
// flag or a family is never split), and the text around it stays. A value already over the limit (set by the page, not
// typed) may shrink but not grow. Pure.

/** `caret` is where what went in ends: after typing or a paste the caret, after a drop the end of its selection. */
type Edit = { before: string; after: string; caret: number; max: number };

const graphemes = new Intl.Segmenter();

export function limitCodePoints({ before, after, caret, max }: Edit): { value: string; caret: number } {
  const was = [...before];
  let over = [...after].length - Math.max(max, was.length);
  if (over <= 0) return { value: after, caret };
  const head = [...after.slice(0, caret)];
  const tail = after.slice(caret);
  // Where what went in starts: nothing that was there before it is ever cut.
  const latest = was.length - [...tail].length;
  let start = 0;
  while (start < latest && was[start] === head[start]) start++;
  const went = Array.from(graphemes.segment(head.slice(start).join("")), (s) => s.segment);
  while (over > 0 && went.length > 0) over -= [...went.pop()!].length;
  const kept = head.slice(0, start).join("") + went.join("");
  return { value: kept + tail, caret: kept.length };
}
