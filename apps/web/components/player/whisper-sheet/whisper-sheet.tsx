"use client";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import type { Actor, Refused, Whisper } from "@inconsistable/core-schema";

import { buzz } from "@/components/ui/alerts-switch/alerts-switch";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { WhisperReply } from "@/components/ui/whisper-reply/whisper-reply";
import type { Send } from "@/hooks/use-table/use-table";
import { swallowStrayTaps } from "@/lib/stray-taps/stray-taps";
import { unreadOf, type Unread } from "@/lib/whispers/whispers";

type WhisperSheetProps = {
  whispers: readonly Whisper[];
  actors: readonly Actor[];
  /** More than one character on this seat: the sheet says which one the whisper is to. */
  several: boolean;
  /** A Test is waiting on this seat: the whisper waits until it is reported. */
  waiting: boolean;
  send: Send;
};

// A whisper the GM sent pops over whatever tab is open (house decision #93), oldest unread first, one at a time, with a
// buzz as it arrives. Closing it or replying marks it read for that reader; the notebook keeps it to reread.
export function WhisperSheet({ whispers, actors, several, waiting, send }: WhisperSheetProps) {
  // Put away on this page: the sheet moves on, even before (or without) the server's read mark.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const unread = unreadOf({ whispers, closed });
  const current = waiting ? undefined : unread[0];
  const currentKey = current?.key;

  // Syncs with the device: one buzz as each whisper comes up.
  useEffect(() => {
    if (currentKey) buzz();
  }, [currentKey]);

  if (!current) return null;
  const { key, reader } = current;
  // The sheet comes down, usually under a finger.
  const handleDone = () => {
    swallowStrayTaps();
    setClosed((cur) => new Set(cur).add(key));
  };
  return (
    <OpenWhisper
      key={key}
      unread={current}
      name={several ? (actors.find((a) => a.id === reader.actorId)?.name ?? "") : null}
      more={unread.length - 1}
      send={send}
      onDone={handleDone}
    />
  );
}

type OpenWhisperProps = {
  unread: Unread;
  /** Which character it is to, when the seat holds more than one. */
  name: string | null;
  more: number;
  send: Send;
  onDone: () => void;
};

// The whisper on screen. It stays until the server has the read mark; a close that failed, or may have, says so and offers
// a way past, so a phone without a signal is never stuck behind it.
function OpenWhisper({ unread, name, more, send, onDone }: OpenWhisperProps) {
  const t = useTranslations("whisper");
  const [failed, setFailed] = useState<Refused | null>(null);
  const [busy, setBusy] = useState(false);
  const { whisper, reader } = unread;
  // Close: marks it read for that reader. A second tap while the first waits for its answer does nothing.
  const handleClose = async () => {
    if (busy) return;
    setBusy(true);
    const r = await send({ type: "whisper.read", whisperId: whisper.id, actorId: reader.actorId });
    setBusy(false);
    if (!r.ok) return setFailed(r);
    onDone();
  };
  return (
    <BottomSheet title={t("sheetTitle")} onClose={handleClose}>
      {/* Above the text: a long whisper scrolls, and both must be in sight of the Close just tapped. No code means no
          answer the app could read, which doesn't prove that the server missed the close. */}
      {failed && (
        <>
          <p className="error" role="alert">
            {failed.code ? failed.error : t("closeUnsure")}
          </p>
          {/* On the left, away from Close on the right, so a second tap on Close can't land on it. */}
          <button className="btn" onClick={onDone} style={{ justifySelf: "start" }}>
            {t("closeAnyway")}
          </button>
        </>
      )}
      {name !== null && <p className="small dim">{t("forName", { name })}</p>}
      <p className="whisper-text">{whisper.text}</p>
      <WhisperReply whisperId={whisper.id} reader={reader} send={send} onSent={onDone} />
      {more > 0 && <p className="small dim">{t("more", { count: more })}</p>}
    </BottomSheet>
  );
}
