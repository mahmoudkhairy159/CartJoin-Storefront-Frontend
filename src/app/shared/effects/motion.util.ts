/**
 * Media-query helpers shared by the effect directives. Every effect collapses
 * under `prefers-reduced-motion`, and pointer-driven ones (cursor, magnetic,
 * tilt, peek) only run on fine pointers.
 */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function hasFinePointer(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/** Cubic ease-out used by count-up and the preloader (matches the prototype). */
export function easeOutCubic(k: number): number {
  return 1 - Math.pow(1 - k, 3);
}
