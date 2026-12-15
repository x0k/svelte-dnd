import type { INTERNALS } from './internals.ts';
import type { Droppable } from './model.ts';

export type DragStatus = 'idle' | 'dragging';

export type StopReason = 'drop' | 'cancel';

export type Unsubscribe = () => void;

export interface DragOperation {
	pointerId: number;
	sourceId: string;
}

export interface DndOptions<Data> {
	plugins?: DndPlugin<Data>[];
	resolveTarget?: TargetResolver<Data>;
}

function _createDnd<Data>({ plugins }: DndOptions<Data> = {}) {
	return {};
}

type DndInternals<Data> = ReturnType<typeof _createDnd<Data>>;

export interface Dnd<Data> {
	[INTERNALS]: DndInternals<Data>;
}

export type DndPlugin<Data> = (dnd: Dnd<Data>) => Unsubscribe;

export type TargetResolver<Data> = (
	dnd: Dnd<Data>,
	op: DragOperation
) => Droppable<Data> | undefined;

export function createDnd<Data>({ plugins = [] }: DndOptions<Data> = {}) {}
