"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { Me } from "@inconsistable/core-schema";

import { ConfirmButton } from "@/components/ui/confirm-button/confirm-button";
import { TransferOffer } from "@/components/ui/transfer-offer/transfer-offer";
import { useTable } from "@/hooks/use-table/use-table";

type NoCharacterProps = { me: Me; text: string };

// A member with no character in a room without a GM: there is no sheet to show, but the room may be offered to them, and
// they may leave it. The socket brings the offer, and reloads the page when the seat changes.
export function NoCharacter({ me, text }: NoCharacterProps) {
  const t = useTranslations("playerApp");
  const { state, send } = useTable(me.campaignId);
  const [error, setError] = useState<string | null>(null);

  // LEAVE: as on the player app's sheet.
  const handleLeave = async () => {
    const r = await send({ type: "seat.leave" });
    // /leave is a route handler that expires the httpOnly cookie, so it needs a full navigation, not a router push.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (r.ok) window.location.href = "/leave";
    else setError(r.error);
  };

  return (
    <main className="center">
      <div className="stack" style={{ justifyItems: "center" }}>
        <p className="status" role="status">
          {text}
        </p>
        {state && (
          <>
            <TransferOffer me={me} state={state} send={send} />
            <ConfirmButton label={t("leave")} warning={t("leaveMember", { count: 0 })} onConfirm={handleLeave} />
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
