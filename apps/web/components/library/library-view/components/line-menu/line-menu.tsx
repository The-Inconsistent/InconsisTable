"use client";
import { useTranslations } from "next-intl";
import { useCallback, useState, type ReactNode, type SyntheticEvent } from "react";

import { Menu } from "@/components/ui/menu/menu";
import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import { ApiMessage, readJson } from "@/lib/api-reply/api-reply";
import { HideReply, exportUrl, type ImportKind } from "@/lib/library/library";

// Brings what a tap opened onto the screen: at the foot of the page a menu, or DELETE's second step, runs off it.
const intoView = (el: Element | null | undefined) => el?.scrollIntoView({ block: "nearest" });

type LineMenuProps = {
  /** What the line is; a ruleset has neither an export nor a delete here. */
  kind: Exclude<ImportKind, "ruleset">;
  id: string;
  slug: string;
  name: string;
  /** Taken down by an admin: it can only be deleted. */
  disabled?: boolean;
  onChanged: () => void;
  /** What the menu says about the item, in small text above its actions. */
  children?: ReactNode;
};

// The "⋯" at the end of a library line: EXPORT and DELETE, the same for a pack, a World and a game module. Either one
// folds the menu, and what the server refuses stands under the line.
export function LineMenu({ kind, id, slug, name, disabled = false, onChanged, children }: LineMenuProps) {
  const t = useTranslations();
  const tr = useRefusal();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Folds the menu an action was tapped in, with the focus back on its "⋯".
  const fold = (e: SyntheticEvent<HTMLElement>) => {
    const menu = e.currentTarget.closest("details");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
  };

  // Syncs with the menu's own fold, whose `toggle` does not bubble: opened or folded, DELETE is back at its first step.
  const watchFold = useCallback((el: HTMLDivElement | null) => {
    const handleToggle = () => {
      setConfirming(false);
      intoView(el?.querySelector("details[open] > .menu-pop"));
    };
    el?.addEventListener("toggle", handleToggle, true);
    return () => el?.removeEventListener("toggle", handleToggle, true);
  }, []);

  // EXPORT: downloads the newest version as the importer takes it back.
  const handleExport = async (e: SyntheticEvent<HTMLElement>) => {
    fold(e);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(exportUrl(kind, id));
      if (!res.ok) {
        const refusal = ApiMessage.safeParse(await readJson(res));
        setError(refusal.success ? tr(refusal.data) : t(`${kind}List.exportFailed`));
      } else {
        const url = URL.createObjectURL(await res.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = kind === "module" ? `${slug}.module.json` : `${slug}.json`;
        link.click();
        URL.revokeObjectURL(url);
      }
    } catch {
      setError(t("status.nosignal"));
    }
    setBusy(false);
  };

  // DELETE, after its second step: hides the item; the server removes it for good once no room uses it. Only a game
  // module's refusal is worth reading as it comes.
  const handleDelete = async (e: SyntheticEvent<HTMLElement>) => {
    fold(e);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/${kind}s/${encodeURIComponent(id)}/hide`, { method: "POST" });
      const reply: unknown = await readJson(res);
      const refusal = ApiMessage.safeParse(reply);
      if (res.ok && HideReply.safeParse(reply).success) onChanged();
      else setError(kind === "module" && !res.ok && refusal.success ? tr(refusal.data) : t(`${kind}List.deleteFailed`));
    } catch {
      setError(t("status.nosignal"));
    }
    setBusy(false);
  };

  return (
    <>
      <div ref={watchFold}>
        <Menu label={t("library.more", { name })}>
          {children}
          <button
            type="button"
            className="act"
            disabled={busy || disabled}
            onClick={handleExport}
            aria-label={t(`${kind}List.exportLabel`, { name })}
          >
            {t(`${kind}List.export`)}
          </button>
          {confirming && <p className="small">{t(`${kind}List.keepCopy`)}</p>}
          <button
            type="button"
            className={confirming ? "btn" : "act"}
            disabled={busy}
            onClick={confirming ? handleDelete : () => setConfirming(true)}
            aria-label={t(`${kind}List.${confirming ? "confirmDeleteLabel" : "deleteLabel"}`, { name })}
          >
            {t(`${kind}List.delete`)}
          </button>
          {confirming && (
            <button type="button" className="act" ref={intoView} onClick={() => setConfirming(false)}>
              {t(`${kind}List.keep`)}
            </button>
          )}
        </Menu>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
