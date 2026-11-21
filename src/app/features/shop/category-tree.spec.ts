import { Category } from '@domain/models/catalog.model';
import { flattenTree, indexTree, matchRange, toggleTreeNode, treeState } from './category-tree';

const node = (id: number, name: string, children: Category[] = []): Category => ({
  id,
  name,
  slug: name.toLowerCase(),
  children,
});

// 1 Home > 2 Kitchen > (4 Mugs, 5 Plates); 1 Home > 3 Textiles > 6 Linen; 7 Garden
const tree = [
  node(1, 'Home', [node(2, 'Kitchen', [node(4, 'Mugs'), node(5, 'Plates')]), node(3, 'Textiles', [node(6, 'Linen')])]),
  node(7, 'Garden'),
];
const index = indexTree(tree);

describe('category tri-state tree', () => {
  it('derives on / implied / mixed / off', () => {
    expect(treeState(2, [2], index)).toBe('on');
    expect(treeState(4, [2], index)).toBe('implied');
    expect(treeState(1, [2], index)).toBe('mixed');
    expect(treeState(7, [2], index)).toBe('off');
  });

  it('checking a parent selects it and drops its descendants', () => {
    expect(toggleTreeNode(1, [4, 6, 7], index)).toEqual([7, 1]);
  });

  it('unchecking an explicit node clears its branch', () => {
    expect(toggleTreeNode(2, [2, 7], index)).toEqual([7]);
  });

  it('unchecking an implied child converts the checked ancestor into explicit siblings', () => {
    expect([...toggleTreeNode(4, [1], index)].sort()).toEqual([3, 5]);
    expect([...toggleTreeNode(5, [2, 7], index)].sort()).toEqual([4, 7]);
  });

  it('flattens with depth and last-sibling flags', () => {
    expect(flattenTree(tree).map((r) => `${r.node.id}:${r.depth}${r.last ? 'L' : ''}`)).toEqual([
      '1:0',
      '2:1',
      '4:2',
      '5:2L',
      '3:1L',
      '6:2L',
      '7:0L',
    ]);
  });

  it('matches case- and accent-insensitively', () => {
    expect(matchRange('Café Linen', 'cafe')).toEqual([0, 4]);
    expect(matchRange('Plates', 'zz')).toBeNull();
  });
});
