import { createDnd, subscribe, type DndPlugin } from '#lib/index.js';
import { resolveTarget } from '#lib/targeting.js';

const logger: DndPlugin = (dnd) =>
  subscribe(dnd, 'finish', ({ reason }) => log(reason));

const dnd = createDnd<Item>({ resolveTarget, plugins: [logger] });
