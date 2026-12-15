const logger: DndPlugin = (dnd) =>
  subscribe(dnd, 'finish', ({ reason }) => log(reason));

const dnd = createDnd<Item>({ resolveTarget, plugins: [logger] });
