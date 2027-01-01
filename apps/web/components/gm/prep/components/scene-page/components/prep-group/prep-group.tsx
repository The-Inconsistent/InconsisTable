import type { ReactNode } from "react";

type PrepGroupProps = { label: string; children: ReactNode };

// One line of a page's index: what it is, and beside it what the scene or the place holds of it.
export function PrepGroup({ label, children }: PrepGroupProps) {
  return (
    <div className="prep-group" role="group" aria-label={label}>
      <span className="act-label" aria-hidden="true">
        {label}
      </span>
      <div>{children}</div>
    </div>
  );
}
