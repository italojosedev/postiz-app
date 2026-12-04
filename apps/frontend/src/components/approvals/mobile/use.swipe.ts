'use client';

import { PointerEvent, useCallback, useRef, useState } from 'react';

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

// Distance on the dominant axis that counts as a decision
const THRESHOLD = 96;
// Distance from which the stamp and the matching button react
const PREVIEW = 24;
// Movement before a touch becomes a drag, so taps on the card still click
const SLOP = 6;

const direction = (dx: number, dy: number): SwipeDirection =>
  Math.abs(dx) >= Math.abs(dy)
    ? dx > 0
      ? 'right'
      : 'left'
    : dy > 0
    ? 'down'
    : 'up';

export const useSwipe = (
  onRelease: (dir: SwipeDirection) => void,
  disabled = false
) => {
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const last = useRef({ dx: 0, dy: 0 });
  const [delta, setDelta] = useState({ dx: 0, dy: 0 });
  const [dragging, setDragging] = useState(false);

  const reset = useCallback(() => {
    origin.current = null;
    last.current = { dx: 0, dy: 0 };
    setDelta({ dx: 0, dy: 0 });
    setDragging(false);
  }, []);

  const bind = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (disabled) {
        return;
      }
      origin.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!origin.current || e.pointerId !== origin.current.id) {
        return;
      }
      // the button was released outside the card, so no pointerup came
      if (e.buttons === 0) {
        return reset();
      }
      const dx = e.clientX - origin.current.x;
      const dy = e.clientY - origin.current.y;
      if (!dragging) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) {
          return;
        }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDragging(true);
      }
      last.current = { dx, dy };
      setDelta({ dx, dy });
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (!origin.current || e.pointerId !== origin.current.id) {
        return;
      }
      const { dx, dy } = last.current;
      const reached = Math.max(Math.abs(dx), Math.abs(dy)) >= THRESHOLD;
      reset();
      if (reached) {
        onRelease(direction(dx, dy));
      }
    },
    onPointerCancel: reset,
  };

  const { dx, dy } = delta;
  const dir =
    dragging && Math.max(Math.abs(dx), Math.abs(dy)) >= PREVIEW
      ? direction(dx, dy)
      : null;

  return { bind, dx, dy, dir, dragging };
};
