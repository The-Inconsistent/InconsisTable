// A text box's limit counted in code points, as the api counts it: `maxLength` counts an emoji as two. Like
// `maxLength`, an edit that goes over is cut at the end of what went in (just before the caret), so the text after it
// stays. A value already over the limit (set by the page, not typed) may shrink but not grow. Pure.

type Edit = { before: string; after: string; caret: number; max: number };

export function limitCodePoints({ before, after, caret, max }: Edit): { value: string; caret: number } {
  const over = [...after].length - Math.max(max, [...before].length);
  if (over <= 0) return { value: after, caret };
  const head = [...after.slice(0, caret)].slice(0, -over).join("");
  return { value: head + after.slice(caret), caret: head.length };
}
