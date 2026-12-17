import type { NamedLine } from "@/lib/creature-lines/creature-lines";

// A list of lines (house decision #242) as it is read at the table: each name in bold, its text under it. A name alone
// is one bold line.
export function NamedLines({ lines }: { lines: readonly NamedLine[] }) {
  return (
    <ul className="named-lines">
      {lines.map((l, i) => (
        <li key={i}>
          <strong>{l.name}</strong>
          {l.text !== "" && <p>{l.text}</p>}
        </li>
      ))}
    </ul>
  );
}
