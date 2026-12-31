"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { LiveState } from "@inconsistable/core-schema";

import { CallForm } from "@/components/gm/tests/components/call-form/call-form";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import type { Send } from "@/hooks/use-table/use-table";

type CallButtonProps = {
  state: LiveState;
  send: Send;
  /** A Test asked for elsewhere (PREP's CALL): the sheet is open on it. */
  testId?: string | null;
  /** The sheet closed: what was asked for is done with. */
  onClose?: () => void;
};

// CALL A TEST, in the GM's header on every tab and on TESTS in a room without a GM: the call form in a sheet that closes
// once the Test is called.
export function CallButton({ state, send, testId = null, onClose }: CallButtonProps) {
  const t = useTranslations("gmApp.header");
  const [opened, setOpened] = useState(false);
  const open = opened || testId !== null;
  const handleClose = () => {
    setOpened(false);
    onClose?.();
  };
  return (
    <>
      <button className="btn" aria-expanded={open} onClick={open ? handleClose : () => setOpened(true)}>
        {t("callTest")}
      </button>
      {open && (
        <BottomSheet title={t("callTest")} onClose={handleClose}>
          <CallForm key={testId} state={state} send={send} initialTestId={testId ?? undefined} onCalled={handleClose} />
        </BottomSheet>
      )}
    </>
  );
}
