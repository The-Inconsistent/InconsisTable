"use client";
import { useTranslations } from "next-intl";

import { useCreatureDesk } from "@/components/gm/creature-editor/creature-desk";
import { isOwn, type CreatureStart } from "@/lib/creature-editor/creature-editor";

type CreatureWriteProps = {
  picked: { pack: string; key: string; type: string; name: string };
  onWrite: (start: CreatureStart) => () => void;
};

// EDIT for one of the GM's own creatures and COPY for any, on the one creature picked (house decision #241). Nothing
// for a seat that writes none.
export function CreatureWrite({ picked, onWrite }: CreatureWriteProps) {
  const t = useTranslations("creatures");
  const { spawnable, open, editing } = useCreatureDesk();
  if (open === null) return null;
  const { pack, key, type, name } = picked;
  return (
    <>
      {isOwn({ spawnable, pack }) && (
        <button
          type="button"
          className="btn sm"
          aria-label={t("editLabel", { name })}
          disabled={editing}
          onClick={onWrite({ from: "edit", pack, key, type })}
        >
          {t("edit")}
        </button>
      )}
      <button
        type="button"
        className="btn sm"
        aria-label={t("copyLabel", { name })}
        disabled={editing}
        onClick={onWrite({ from: "copy", pack, key, type })}
      >
        {t("copy")}
      </button>
    </>
  );
}
