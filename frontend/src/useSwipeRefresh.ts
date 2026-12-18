import { useRef, useState, type TouchEvent, type TouchList } from "react";

const EDGE = 3;
const TRIGGER = 72;

interface Gesture {
  id: number;
  x: number;
  y: number;
  top: boolean;
  bottom: boolean;
  section: string;
}

function edges(element: HTMLElement) {
  return {
    top: element.scrollTop <= EDGE,
    bottom: element.scrollHeight - element.clientHeight - element.scrollTop <= EDGE,
  };
}

export function useSwipeRefresh(section: string, enabled: boolean, busy: boolean, refresh: () => void) {
  const gesture = useRef<Gesture | null>(null);
  const [hint, setHint] = useState<"pull" | "release" | null>(null);

  const reset = () => {
    gesture.current = null;
    setHint(null);
  };

  const distance = (event: TouchEvent<HTMLElement>, touchList: TouchList) => {
    const start = gesture.current;
    if (!enabled || busy || !start || start.section !== section) return 0;
    const touch = Array.from(touchList).find((item) => item.identifier === start.id);
    if (!touch) return 0;
    const deltaY = touch.clientY - start.y;
    const deltaX = Math.abs(touch.clientX - start.x);
    if (deltaX > 14 && deltaX >= Math.abs(deltaY)) {
      reset();
      return 0;
    }
    const current = edges(event.currentTarget);
    if (deltaY > 0 && start.top && current.top) return deltaY;
    if (deltaY < 0 && start.bottom && current.bottom) return -deltaY;
    if (Math.abs(deltaY) > 16) reset();
    return 0;
  };

  return {
    hint: enabled ? hint : null,
    touchHandlers: {
      onTouchStart(event: TouchEvent<HTMLElement>) {
        reset();
        if (!enabled || busy || event.touches.length !== 1) return;
        if (event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable], [role=dialog]")) return;
        if (getComputedStyle(event.currentTarget).overflowY === "visible") return;
        const touch = event.touches[0];
        const edge = edges(event.currentTarget);
        if (edge.top || edge.bottom) {
          gesture.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY, section, ...edge };
        }
      },
      onTouchMove(event: TouchEvent<HTMLElement>) {
        if (!gesture.current) return;
        if (event.touches.length !== 1) {
          reset();
          return;
        }
        const pulled = distance(event, event.touches);
        setHint(pulled >= TRIGGER ? "release" : pulled >= 20 ? "pull" : null);
      },
      onTouchEnd(event: TouchEvent<HTMLElement>) {
        if (!gesture.current) return;
        const pulled = distance(event, event.changedTouches);
        reset();
        if (pulled >= TRIGGER) refresh();
      },
      onTouchCancel: reset,
    },
  };
}
