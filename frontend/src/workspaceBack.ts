import { useLayoutEffect, useRef } from "react";

interface BackAction {
  priority: number;
  run: () => void;
}

const actions = new Set<BackAction>();

export function useBackAction(active: boolean, run: () => void, priority = 0) {
  const runRef = useRef(run);
  useLayoutEffect(() => { runRef.current = run; }, [run]);
  useLayoutEffect(() => {
    if (!active) return;
    const action = { priority, run: () => runRef.current() };
    actions.add(action);
    return () => { actions.delete(action); };
  }, [active, priority]);
}

declare global {
  interface Window {
    ecmmsHandleBack?: () => boolean;
  }
}

export function handleWorkspaceBack() {
  const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
  if (dialog) {
    if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
    return true;
  }

  let next: BackAction | undefined;
  for (const action of actions) {
    if (!next || action.priority >= next.priority) next = action;
  }
  if (!next) return false;
  next.run();
  return true;
}

window.ecmmsHandleBack = handleWorkspaceBack;

window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  if (Array.from(actions).some((action) => action.priority >= 10) || document.querySelector("dialog[open]")) {
    if (handleWorkspaceBack()) event.preventDefault();
  }
});

export function openSection<Section>(trail: Section[], next: Section): Section[] {
  if (trail[trail.length - 1] === next) return trail;
  const previous = trail.indexOf(next);
  return previous >= 0 ? trail.slice(0, previous + 1) : [...trail, next];
}
