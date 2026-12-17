"use client";
import { ArrowLeft, ChevronDown, Maximize2, Minimize2, Minus, Plus, Undo2, WifiOff, X } from "lucide-react";
import { AnimatePresence, m, type PanInfo } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { HOLD_CONFIRM_MS, SPRINGS } from "./constants";
import type { SpikeClock, SpikeCondition } from "./data";
import { conditionIconFor, GameIcon, type GameIconName } from "./icons";

// ---------- StatusBadge (IBM Carbon 3-of-4 redundant encoding: color + game-icon + border + word) ----------
export function StatusBadge({
  condition,
  compact = false,
  onClick,
}: {
  condition: SpikeCondition;
  compact?: boolean;
  onClick?: () => void;
}) {
  const iconName = conditionIconFor(condition.shape, condition.id);
  const inner = (
    <>
      <GameIcon name={iconName} size={compact ? 13 : 15} className="ls-badge-icon" />
      <span className="ls-badge-label">{condition.label}</span>
      {condition.turnsLeft !== undefined && (
        <span className="ls-badge-turns">{compact ? `${condition.turnsLeft}t` : `${condition.turnsLeft}r`}</span>
      )}
    </>
  );

  if (onClick) {
    return (
      <m.button
        type="button"
        layout="position"
        whileTap={{ scale: 0.96 }}
        transition={SPRINGS.snappy}
        className="ls-badge"
        data-tone={condition.tone}
        data-shape={condition.shape}
        onClick={onClick}
      >
        {inner}
      </m.button>
    );
  }
  return (
    <m.span
      layout="position"
      transition={SPRINGS.snappy}
      className="ls-badge"
      data-tone={condition.tone}
      data-shape={condition.shape}
    >
      {inner}
    </m.span>
  );
}

// ---------- VitalMeter (resource bar with trailing damage ghost + tabular numbers + fat-finger steppers) ----------
export function VitalMeter({
  label,
  value,
  max,
  note,
  icon = "heart",
  direction = "pool",
  onDelta,
  onOpenKeypad,
  compact = false,
}: {
  label: string;
  value: number;
  max: number;
  note?: string;
  icon?: GameIconName;
  direction?: "pool" | "harm";
  onDelta?: (delta: number) => void;
  onOpenKeypad?: () => void;
  compact?: boolean;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const [ghostPct, setGhostPct] = useState(pct);
  const [flash, setFlash] = useState<"hurt" | "heal" | null>(null);
  const prevRef = useRef(value);

  // Syncs trailing ghost bar and directional flash timer with live value changes.
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = value;
    if (prev === value) return;
    const tookHarm = direction === "harm" ? value > prev : value < prev;
    setFlash(tookHarm ? "hurt" : "heal");
    const ghostTimer = window.setTimeout(() => setGhostPct(pct), tookHarm ? 320 : 40);
    const flashTimer = window.setTimeout(() => setFlash(null), 480);
    return () => {
      window.clearTimeout(ghostTimer);
      window.clearTimeout(flashTimer);
    };
  }, [value, pct, direction]);

  // Harm counts UP (0% = healthy, >=75% = critical); Pool counts DOWN (<=25% = critical).
  const band =
    direction === "harm"
      ? pct >= 75
        ? "crit"
        : pct >= 40
          ? "warn"
          : "ok"
      : pct <= 25
        ? "crit"
        : pct <= 55
          ? "warn"
          : "ok";

  return (
    <div className="ls-vital" data-compact={compact || undefined} data-band={band} data-flash={flash ?? undefined}>
      {!compact && (
        <div className="ls-vital-head">
          <span className="ls-vital-label">
            <GameIcon name={icon} size={15} className="ls-inline-icon" />
            {label}
          </span>
          {note && <span className="ls-vital-note">{note}</span>}
        </div>
      )}
      <div className="ls-vital-controls">
        {onDelta && (
          <m.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={SPRINGS.snappy}
            className="ls-step-btn"
            aria-label={`Decrease ${label}`}
            onClick={() => onDelta(-1)}
          >
            <Minus size={18} strokeWidth={2.5} aria-hidden="true" />
          </m.button>
        )}
        <button
          type="button"
          className="ls-meter-trigger"
          onClick={onOpenKeypad}
          disabled={!onOpenKeypad}
          aria-label={onOpenKeypad ? `Adjust ${label}: ${value} of ${max}` : undefined}
        >
          <span className="ls-meter-track" aria-hidden="true">
            <span className="ls-meter-ghost" style={{ width: `${Math.max(ghostPct, pct)}%` }} />
            <m.span
              className="ls-meter-fill"
              animate={{ width: `${pct}%` }}
              transition={SPRINGS.spatial}
            />
          </span>
          <span className="ls-meter-nums">
            <m.strong
              key={value}
              initial={{ y: flash === "hurt" ? -6 : 6, opacity: 0.4 }}
              animate={{ y: 0, opacity: 1 }}
              transition={SPRINGS.snappy}
              className="ls-num"
            >
              {value}
            </m.strong>
            <span className="ls-num-max">/{max}</span>
          </span>
        </button>
        {onDelta && (
          <m.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={SPRINGS.snappy}
            className="ls-step-btn"
            aria-label={`Increase ${label}`}
            onClick={() => onDelta(1)}
          >
            <Plus size={18} strokeWidth={2.5} aria-hidden="true" />
          </m.button>
        )}
      </div>
    </div>
  );
}

// ---------- PipTrack (direct 1-tap discrete slot boxes for small pools max <= 8) ----------
export function PipTrack({
  label,
  value,
  max,
  note,
  direction = "pool",
  onSet,
}: {
  label: string;
  value: number;
  max: number;
  note?: string;
  direction?: "pool" | "harm";
  onSet: (nextValue: number) => void;
}) {
  const slots = Array.from({ length: Math.max(1, max) }, (_, i) => i + 1);

  // Tapping the current filled edge decrements by 1; tapping any other slot sets value directly.
  const handleSlot = (slot: number) => {
    onSet(slot === value ? slot - 1 : slot);
  };

  return (
    <div className="ls-pip-row" data-direction={direction}>
      <div className="ls-vital-head">
        <span className="ls-vital-label">
          <GameIcon name={direction === "harm" ? "heart" : "sparkles"} size={14} className="ls-inline-icon" />
          {label}
        </span>
        <span className="ls-vital-note ls-num">
          {value}/{max}
          {note ? ` · ${note}` : ""}
        </span>
      </div>
      <div className="ls-pip-slots" role="group" aria-label={label}>
        {slots.map((slot) => {
          const filled = slot <= value;
          return (
            <m.button
              key={slot}
              type="button"
              whileTap={{ scale: 0.88 }}
              transition={SPRINGS.snappy}
              className="ls-pip-slot"
              data-filled={filled || undefined}
              aria-pressed={filled}
              aria-label={`${label}: set to ${slot === value ? slot - 1 : slot} of ${max}`}
              onClick={() => handleSlot(slot)}
            >
              <m.span
                className="ls-pip-fill"
                initial={false}
                animate={{ scale: filled ? 1 : 0.25, opacity: filled ? 1 : 0 }}
                transition={SPRINGS.snappy}
              />
            </m.button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- GlanceBar (zero-button read-only vital bar for quiet resting combatant rows) ----------
export function GlanceBar({
  value,
  max,
  suffix = "",
  icon = "heart",
  direction = "pool",
}: {
  value: number;
  max: number;
  suffix?: string;
  icon?: GameIconName;
  direction?: "pool" | "harm";
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const band =
    direction === "harm"
      ? pct >= 75
        ? "crit"
        : pct >= 40
          ? "warn"
          : "ok"
      : pct <= 25
        ? "crit"
        : pct <= 55
          ? "warn"
          : "ok";
  return (
    <div className="ls-glance-bar" data-band={band} data-direction={direction}>
      <span className="ls-glance-track" aria-hidden="true">
        <m.span className="ls-glance-fill" animate={{ width: `${pct}%` }} transition={SPRINGS.spatial} />
      </span>
      <span className="ls-glance-num ls-num">
        <GameIcon name={icon} size={13} className="ls-glance-icon" />
        <span>
          {value}
          <span className="ls-num-max">
            /{max}
            {suffix}
          </span>
        </span>
      </span>
    </div>
  );
}

// ---------- ClockSvg (clean segmented SVG clock with clickable tick) ----------
export function ClockSvg({
  clock,
  size = 44,
  onTick,
}: {
  clock: SpikeClock;
  size?: number;
  onTick?: () => void;
}) {
  const r = 18;
  const cx = 22;
  const cy = 22;
  const wedges = Array.from({ length: clock.segments }, (_, i) => {
    const startAngle = (i / clock.segments) * Math.PI * 2 - Math.PI / 2;
    const endAngle = ((i + 1) / clock.segments) * Math.PI * 2 - Math.PI / 2;
    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);
    const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
    const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    return { i, d, filled: i < clock.filled };
  });

  const body = (
    <>
      <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden="true" className="ls-clock-svg">
        {wedges.map((w) => (
          <path key={w.i} d={w.d} className={w.filled ? "ls-clock-wedge is-filled" : "ls-clock-wedge"} />
        ))}
        <circle cx={cx} cy={cy} r={r} className="ls-clock-ring" />
      </svg>
      <span className="ls-clock-meta">
        <span className="ls-clock-name">{clock.label}</span>
        <span className="ls-clock-count ls-num">
          {clock.filled}/{clock.segments}
        </span>
      </span>
    </>
  );

  if (onTick) {
    return (
      <m.button
        type="button"
        whileTap={{ scale: 0.96 }}
        transition={SPRINGS.snappy}
        className="ls-clock"
        onClick={onTick}
        aria-label={`Tick ${clock.label} (${clock.filled} of ${clock.segments})`}
      >
        {body}
      </m.button>
    );
  }
  return <div className="ls-clock">{body}</div>;
}

// ---------- LiveDock (1-row glanceable status strip replacing stacked banners) ----------
export function LiveDock({
  turnText,
  turnActive,
  offline,
  offlineText,
  openTestCount,
  clocksCount,
  onExpand,
}: {
  turnText: string;
  turnActive: boolean;
  offline: boolean;
  offlineText: string;
  openTestCount: number;
  clocksCount: number;
  onExpand: () => void;
}) {
  return (
    <div className="ls-dock" role="region" aria-label="Live table status">
      {offline && (
        <div className="ls-dock-offline" role="status">
          <WifiOff size={14} aria-hidden="true" />
          <span>{offlineText}</span>
        </div>
      )}
      <div className="ls-dock-bar">
        <button type="button" className="ls-dock-main" onClick={onExpand}>
          <span className="ls-dock-dot" data-active={turnActive || undefined} aria-hidden="true" />
          <span className="ls-dock-turn">{turnText}</span>
          <span className="ls-dock-pills">
            {openTestCount > 0 && (
              <span className="ls-pill is-accent">
                <GameIcon name="d20" size={13} />
                Test · {openTestCount}
              </span>
            )}
            {clocksCount > 0 && (
              <span className="ls-pill">
                <GameIcon name="clock" size={13} />
                {clocksCount}
              </span>
            )}
          </span>
          <ChevronDown size={16} className="ls-dock-chevron" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

// ---------- SpringSheet (phone interruptible drag-to-dismiss bottom sheet) ----------
export function SpringSheet({
  open,
  title,
  kicker,
  tall = false,
  onBack,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  kicker?: string;
  tall?: boolean;
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  // Closes sheet on Escape key.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Dismisses sheet when dragged down with sufficient offset or velocity.
  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 420) onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="ls-sheet-layer" role="dialog" aria-modal="true" aria-label={title}>
          <m.button
            type="button"
            className="ls-backdrop"
            aria-label="Close sheet"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SPRINGS.effect}
            onClick={onClose}
          />
          <m.div
            className="ls-sheet"
            data-tall={tall || undefined}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={SPRINGS.sheet}
            drag="y"
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0.08, bottom: 0.35 }}
            onDragEnd={handleDragEnd}
          >
            <div className="ls-sheet-handle" aria-hidden="true" />
            <div className="ls-sheet-head">
              <div className="ls-drawer-title-group">
                {onBack && (
                  <button type="button" className="ls-icon-btn" onClick={onBack} aria-label="Back">
                    <ArrowLeft size={18} aria-hidden="true" />
                  </button>
                )}
                <div className="ls-drawer-titles">
                  {kicker && <div className="ls-kicker">{kicker}</div>}
                  <h3 className="ls-sheet-title">{title}</h3>
                </div>
              </div>
              <button type="button" className="ls-icon-btn" onClick={onClose} aria-label="Close">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="ls-sheet-body">{children}</div>
          </m.div>
        </div>
      )}
    </AnimatePresence>
  );
}

// ---------- InspectorPane (tablet/desktop slide-over drawer with optional expand & back) ----------
export function InspectorPane({
  open,
  title,
  kicker,
  size = "sm",
  expanded = false,
  onToggleExpand,
  onBack,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  kicker?: string;
  size?: "sm" | "md" | "lg";
  expanded?: boolean;
  onToggleExpand?: () => void;
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  // Closes drawer on Escape key.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="ls-drawer-layer" role="dialog" aria-modal="true" aria-label={title}>
          <m.button
            type="button"
            className="ls-backdrop"
            aria-label="Close drawer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SPRINGS.effect}
            onClick={onClose}
          />
          <m.aside
            className="ls-inspector"
            data-size={expanded ? "wide" : size}
            aria-label={title}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={SPRINGS.sheet}
          >
            <div className="ls-inspector-head">
              <div className="ls-drawer-title-group">
                {onBack && (
                  <button type="button" className="ls-icon-btn" onClick={onBack} aria-label="Back">
                    <ArrowLeft size={18} aria-hidden="true" />
                  </button>
                )}
                <div className="ls-drawer-titles">
                  {kicker && <div className="ls-kicker">{kicker}</div>}
                  <h3 className="ls-sheet-title">{title}</h3>
                </div>
              </div>
              <div className="ls-drawer-head-actions">
                {onToggleExpand && (
                  <button
                    type="button"
                    className="ls-icon-btn"
                    onClick={onToggleExpand}
                    aria-label={expanded ? "Compact drawer" : "Expand drawer for prep"}
                    title={expanded ? "Compact drawer" : "Expand for prep"}
                  >
                    {expanded ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
                  </button>
                )}
                <button type="button" className="ls-icon-btn" onClick={onClose} aria-label="Close drawer">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="ls-inspector-body">{children}</div>
          </m.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

// ---------- HoldButton (1.4s hold-to-confirm for destructive tabletop actions) ----------
export function HoldButton({
  label,
  holdingLabel,
  icon = "flag",
  onConfirm,
}: {
  label: string;
  holdingLabel: string;
  icon?: GameIconName;
  onConfirm: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);

  // Starts hold-to-confirm timer; cancels cleanly on release or pointer leave.
  const handleStart = () => {
    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      setHolding(false);
      onConfirm();
    }, HOLD_CONFIRM_MS);
  };
  const handleCancel = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  return (
    <button
      type="button"
      className="ls-hold-btn"
      data-holding={holding || undefined}
      onPointerDown={handleStart}
      onPointerUp={handleCancel}
      onPointerLeave={handleCancel}
      onPointerCancel={handleCancel}
    >
      <span className="ls-hold-fill" aria-hidden="true" />
      <span className="ls-hold-text">
        <GameIcon name={icon} size={14} />
        <span>{holding ? holdingLabel : label}</span>
      </span>
    </button>
  );
}

// ---------- UndoToastStack (floating non-blocking feedback + real Undo) ----------
export type SpikeToast = {
  id: number;
  message: string;
  onUndo?: () => void;
};

export function UndoToastStack({
  toasts,
  onDismiss,
}: {
  toasts: readonly SpikeToast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="ls-toast-stack" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <m.div
            key={toast.id}
            layout
            initial={{ y: 18, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 10, opacity: 0, scale: 0.96 }}
            transition={SPRINGS.snappy}
            className="ls-toast"
          >
            <span className="ls-toast-msg">{toast.message}</span>
            {toast.onUndo && (
              <button
                type="button"
                className="ls-toast-undo"
                onClick={() => {
                  toast.onUndo?.();
                  onDismiss(toast.id);
                }}
              >
                <Undo2 size={14} aria-hidden="true" />
                <span>Undo</span>
              </button>
            )}
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
