"use client";
import { useTranslations } from "next-intl";

import type { XpAward } from "@inconsistable/core-schema";

type AwardNoticeProps = {
  /** The awards this phone has not been shown yet, each with its character's name. */
  awards: readonly { award: XpAward; name: string }[];
  /** The seat holds several characters: each line names whose it is. */
  several: boolean;
  onDismiss: () => void;
};

// XP the GM just gave one of this phone's characters (house decision #233): "+4 XP · cracked the cipher", once; the
// dismiss marks it seen on this device. Told as the action notices are, a slip that rises in.
export function AwardNotice({ awards, several, onDismiss }: AwardNoticeProps) {
  const t = useTranslations("xpAwards");
  return (
    <div className="stack spend-notices" role="status" aria-live="polite" aria-label={t("noticeLabel")}>
      {awards.length > 0 && (
        <div className="spend-notice row action-notices">
          <ul className="stack">
            {awards.map(({ award: a, name }) => (
              <li key={a.id} data-stat="xp">
                {several && <strong>{t("whose", { name })} </strong>}
                {a.reason ? t("lineWhy", { xp: a.amount, reason: a.reason }) : t("line", { xp: a.amount })}
              </li>
            ))}
          </ul>
          <button className="btn sm" onClick={onDismiss}>
            {t("dismiss")}
          </button>
        </div>
      )}
    </div>
  );
}
