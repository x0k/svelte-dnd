import type { Attachment } from 'svelte/attachments';
import type { Dnd } from './dnd.ts';
import { OWNER } from './internals.ts';
import type { Draggable } from './model.ts';

export interface DraggableOptions<Data> {
	id?: string;
	data?: () => Data | undefined;
}

export function createDraggable<Data>(
	ctx: Dnd<Data>,
	options: DraggableOptions<Data>
): Draggable<Data> {
	const id = options.id ?? crypto.randomUUID();
	return {
		id,
		[OWNER]: ctx
	};
}

export function drag<Data>(draggable: Draggable<Data>): Attachment<HTMLElement> {
	return (el) => {};
}
