import { useSyncExternalStore } from 'react';

/** A sheet, a panel or a dialog that is open over the page. */
interface Modal {
  readonly holds: 'item' | 'form';
  /** Where the undo message stands while this one is on top: focus cannot leave a modal. */
  readonly slot: HTMLElement;
}

let modals: readonly Modal[] = [];
const listeners = new Set<() => void>();
const set = (next: readonly Modal[]) => {
  modals = next;
  listeners.forEach((changed) => changed());
};

export function addModal(modal: Modal) {
  set([...modals, modal]);
  return () => set(modals.filter((other) => other !== modal));
}

const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

/** The open ones, the top one last. */
export const useOpenModals = () => useSyncExternalStore(subscribe, () => modals);
