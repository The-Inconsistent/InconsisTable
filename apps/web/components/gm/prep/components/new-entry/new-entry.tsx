"use client";
import { useTranslations } from "next-intl";
import { useState, type FormEvent, type ReactNode } from "react";

type NewEntryProps = {
  id: string;
  /** The button at rest: "New area". */
  label: string;
  /** The name's field: "Name a new area". */
  field: string;
  /** CREATE with a name; `data` carries what `children` ask besides. True closes the field. */
  onMake: (args: { title: string; data: FormData }) => Promise<boolean>;
  children?: ReactNode;
};

// + NEW on PREP's board: a quiet button that opens a name field in its place.
export function NewEntry({ id, label, field, onMake, children }: NewEntryProps) {
  const t = useTranslations("prep");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // CREATE: a refusal keeps the field open, with what was typed.
  const handleMake = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const title = String(data.get("title")).trim();
    if (!title) return;
    setBusy(true);
    const made = await onMake({ title, data });
    setBusy(false);
    if (made) setOpen(false);
  };

  if (!open)
    return (
      <button className="act" onClick={() => setOpen(true)}>
        <span aria-hidden="true">+</span> {label}
      </button>
    );
  return (
    <form className="row new-entry" aria-label={label} onSubmit={handleMake}>
      <input id={id} name="title" aria-label={field} placeholder={field} maxLength={200} required autoFocus />
      {children}
      <button className="btn primary" disabled={busy}>
        {t("create")}
      </button>
      <button type="button" className="act" onClick={() => setOpen(false)}>
        {t("cancel")}
      </button>
    </form>
  );
}
