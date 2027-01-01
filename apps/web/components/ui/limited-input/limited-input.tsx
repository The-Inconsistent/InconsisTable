"use client";
import { useRef, type ChangeEvent, type CompositionEvent, type InputHTMLAttributes } from "react";

import { limitCodePoints } from "@/lib/code-points/code-points";

type LimitedInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "maxLength" | "onCompositionStart" | "onCompositionEnd"
> & { value: string; max: number; onValue: (value: string) => void };

// A text input that takes up to `max` code points. An input method's composition is left alone until it ends, as
// `maxLength` leaves it, or a half-typed Vietnamese syllable would be cut.
export function LimitedInput({ value, max, onValue, ...props }: LimitedInputProps) {
  // The value as it was when the composition began.
  const composedFrom = useRef(value);

  // Cuts the box to the limit, keeping the caret where the cut was made.
  const apply = (input: HTMLInputElement, before: string) => {
    const after = input.value;
    const cut = limitCodePoints({ before, after, caret: input.selectionStart ?? after.length, max });
    if (cut.value !== after) {
      input.value = cut.value;
      input.setSelectionRange(cut.caret, cut.caret);
    }
    onValue(cut.value);
  };
  // Every edit; one made by a composition waits for it to end.
  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.nativeEvent instanceof InputEvent && e.nativeEvent.isComposing) return onValue(e.target.value);
    apply(e.target, value);
  };
  // The composition's text is final.
  const handleCompositionEnd = (e: CompositionEvent<HTMLInputElement>) => apply(e.currentTarget, composedFrom.current);

  return (
    <input
      {...props}
      value={value}
      onChange={handleChange}
      onCompositionStart={() => (composedFrom.current = value)}
      onCompositionEnd={handleCompositionEnd}
    />
  );
}
