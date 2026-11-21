import { Category } from '@domain/models/catalog.model';

/**
 * Tri-state category selection. The URL keeps only *explicit* ids; the backend
 * includes descendants of a selected category, so children of a checked parent
 * render as implied-checked.
 *
 * - `on`       explicitly selected
 * - `implied`  an ancestor is selected (shown checked, muted)
 * - `mixed`    some descendant is selected (indeterminate)
 * - `off`      nothing in this branch is selected
 */
export type TreeState = 'on' | 'implied' | 'mixed' | 'off';

export interface TreeIndex {
  byId: Map<number, Category>;
  parentOf: Map<number, number | null>;
}

export function indexTree(roots: readonly Category[]): TreeIndex {
  const byId = new Map<number, Category>();
  const parentOf = new Map<number, number | null>();
  const walk = (nodes: readonly Category[], parent: number | null) => {
    for (const node of nodes) {
      byId.set(node.id, node);
      parentOf.set(node.id, parent);
      walk(node.children ?? [], node.id);
    }
  };
  walk(roots, null);
  return { byId, parentOf };
}

export function ancestorsOf(id: number, index: TreeIndex): number[] {
  const out: number[] = [];
  let parent = index.parentOf.get(id) ?? null;
  while (parent !== null) {
    out.push(parent);
    parent = index.parentOf.get(parent) ?? null;
  }
  return out;
}

export function descendantsOf(node: Category): number[] {
  const out: number[] = [];
  const walk = (children: readonly Category[] | undefined) => {
    for (const child of children ?? []) {
      out.push(child.id);
      walk(child.children);
    }
  };
  walk(node.children);
  return out;
}

export function treeState(id: number, selected: readonly number[], index: TreeIndex): TreeState {
  if (selected.includes(id)) return 'on';
  if (ancestorsOf(id, index).some((a) => selected.includes(a))) return 'implied';
  const node = index.byId.get(id);
  if (node && descendantsOf(node).some((d) => selected.includes(d))) return 'mixed';
  return 'off';
}

/**
 * Next explicit selection after the shopper clicks `id`:
 * - checking a node selects it and drops its (now implied) descendants;
 * - unchecking an explicit node clears it and its descendants;
 * - unchecking an implied node replaces the selected ancestor with explicit
 *   siblings along the path, so everything else under it stays selected.
 */
export function toggleTreeNode(id: number, selected: readonly number[], index: TreeIndex): number[] {
  const node = index.byId.get(id);
  const state = treeState(id, selected, index);
  const below = node ? descendantsOf(node) : [];

  if (state === 'on') {
    return selected.filter((s) => s !== id && !below.includes(s));
  }

  if (state === 'implied') {
    const path = [id, ...ancestorsOf(id, index)];
    const anchorAt = path.findIndex((p, i) => i > 0 && selected.includes(p));
    const anchor = path[anchorAt] ?? id;
    const anchorNode = index.byId.get(anchor);
    const removed = new Set([anchor, ...(anchorNode ? descendantsOf(anchorNode) : [])]);
    const next = selected.filter((s) => !removed.has(s));
    // Walk down from the anchor: at each level keep every sibling except the path node.
    for (let i = anchorAt; i > 0; i--) {
      const parent = index.byId.get(path[i] ?? -1);
      for (const child of parent?.children ?? []) {
        if (child.id !== path[i - 1]) next.push(child.id);
      }
    }
    return next;
  }

  return [...selected.filter((s) => !below.includes(s)), id];
}

/** Flattened rows for rendering: depth drives the indent and tree lines. */
export interface TreeRow {
  node: Category;
  depth: number;
  last: boolean;
}

export function flattenTree(roots: readonly Category[]): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (nodes: readonly Category[], depth: number) => {
    nodes.forEach((node, i) => {
      rows.push({ node, depth, last: i === nodes.length - 1 });
      walk(node.children ?? [], depth + 1);
    });
  };
  walk(roots, 0);
  return rows;
}

/** Case- and accent-insensitive match position for highlighting (`-1` when absent). */
export function matchRange(text: string, term: string): [number, number] | null {
  const needle = fold(term.trim());
  if (!needle) return null;
  const at = fold(text).indexOf(needle);
  return at < 0 ? null : [at, at + needle.length];
}

/** Lower-cases and strips Latin diacritics and Arabic tashkeel, keeping string length stable. */
export function fold(value: string): string {
  return value
    .split('')
    .map((ch) => {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      const plain = base.length === 1 ? base : ch;
      if (/[ً-ْ]/.test(plain)) return ' ';
      const lower = plain.toLowerCase();
      return lower.length === 1 ? lower : plain;
    })
    .join('');
}
