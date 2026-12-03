/**
 * Cross-page toast: set a message before redirecting, consume it on the next page.
 * Survives full-page navigation via sessionStorage.
 */
const KEY = 'resumora_next_toast';

export function setNextToast(message: string): void {
  try {
    sessionStorage.setItem(KEY, message);
  } catch {
    /* ignore */
  }
}

export function consumeNextToast(): string | null {
  try {
    const m = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return m;
  } catch {
    return null;
  }
}
