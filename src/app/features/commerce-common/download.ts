/** Saves a fetched blob (invoice PDF) through a temporary object URL. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Shortens a UUID/reference for display: `6f3a…91c2`. */
export function shortRef(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value.length <= 12 ? value : `${value.slice(0, 4)}…${value.slice(-4)}`;
}
