import { Signal, linkedSignal } from '@angular/core';

/** A failed URL is shared by all views of a row until its directory refreshes. */
export function directoryImages(rows: Signal<readonly unknown[]>) {
  const failed = linkedSignal({ source: rows, computation: () => new Set<string>() });
  return {
    resolve(source?: string | null): string | null {
      const url = source?.trim();
      return url && !failed().has(url) ? url : null;
    },
    markBroken(url: string): void {
      failed.update((urls) => new Set(urls).add(url));
    },
  };
}

/** Up to two initials when a vendor or brand has no usable logo. */
export function directoryInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}
