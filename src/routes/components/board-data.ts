export interface Item {
  id: string;
  label: string;
}

export type ColumnId =
  | 'first'
  | 'second'
  | 'third'
  | 'fourth'
  | 'fifth'
  | 'sixth';

export interface ColumnDef {
  id: ColumnId;
  title: string;
  itemCount: number;
}

export type BoardEntity = Item | ColumnDef;

export const COLUMN_DEFS: ColumnDef[] = [
  { id: 'first', title: 'First', itemCount: 3 },
  { id: 'second', title: 'Second', itemCount: 2 },
  { id: 'third', title: 'Third', itemCount: 6 },
  { id: 'fourth', title: 'Fourth', itemCount: 6 },
  { id: 'fifth', title: 'Fifth', itemCount: 4 },
  { id: 'sixth', title: 'Sixth', itemCount: 3 },
];

const LABELS = [
  'Alpha',
  'Beta',
  'Gamma',
  'Delta',
  'Epsilon',
  'Zeta',
  'Eta',
  'Theta',
  'Iota',
  'Kappa',
  'Lambda',
  'Mu',
  'Nu',
  'Xi',
  'Omicron',
  'Pi',
  'Rho',
  'Sigma',
  'Tau',
  'Upsilon',
  'Phi',
  'Chi',
  'Psi',
  'Omega',
];

export function createInitialColumns(): Record<ColumnId, Item[]> {
  let next = 0;
  const columns = {} as Record<ColumnId, Item[]>;
  for (const column of COLUMN_DEFS) {
    columns[column.id] = Array.from({ length: column.itemCount }, () => {
      const label = LABELS[next++]!;
      return { id: `item-${next}`, label };
    });
  }
  return columns;
}

export function isItem(value: BoardEntity): value is Item {
  return typeof value === 'object' && value !== null && 'label' in value;
}

export function isColumn(value: BoardEntity): value is ColumnDef {
  return typeof value === 'object' && value !== null && 'title' in value;
}
