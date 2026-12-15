import type { Dnd } from './dnd.ts';
import type { OWNER } from './internals.ts';

export interface Point {
	readonly x: number;
	readonly y: number;
}

export type Shape = {
	left: number;
	top: number;
	width: number;
	height: number;
};

export interface PositionSnapshot {
	current: Point;
	initial: Point;
}

export interface Draggable<Data> {
	id: string;
	[OWNER]: Dnd<Data>;
}

export interface Droppable<Data> {
	id: string;
	[OWNER]: Dnd<Data>;
}
