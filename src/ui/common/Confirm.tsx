import { useEffect, useRef, useState } from 'preact/hooks';
import { Sheet } from './Sheet';

/**
 * A clear question for something that cannot be undone. The safe answer is
 * the big first button; the other one must be pressed and held for a moment,
 * so it never happens by accident (or by a small child's quick tap).
 */
export function Confirm({
  title,
  text,
  safeLabel,
  holdLabel,
  onSafe,
  onConfirm,
}: {
  title: string;
  text: string;
  safeLabel: string;
  holdLabel: string;
  onSafe: () => void;
  onConfirm: () => void;
}) {
  return (
    <Sheet title={title} onClose={onSafe} small>
      <p class="confirm-text">{text}</p>
      <div class="confirm-buttons">
        <button class="button button-go button-wide" onClick={onSafe}>
          {safeLabel}
        </button>
        <HoldButton label={holdLabel} onDone={onConfirm} />
      </div>
    </Sheet>
  );
}

const HOLD_MS = 1200;

export function HoldButton({ label, onDone }: { label: string; onDone: () => void }) {
  const [held, setHeld] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const start = () => {
    setHeld(true);
    timer.current = setTimeout(() => {
      setHeld(false);
      onDone();
    }, HOLD_MS);
  };
  const stop = () => {
    setHeld(false);
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return (
    <button
      class={`button button-danger button-wide hold-button${held ? ' is-held' : ''}`}
      style={{ '--hold': `${HOLD_MS}ms` }}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) start();
      }}
      onKeyUp={stop}
    >
      <span class="hold-fill" aria-hidden="true" />
      <span class="hold-label">{label}</span>
    </button>
  );
}
