const dnd = createDnd<Item>({
  resolveTarget,
  plugins: [pointerSensor()],
});

// Monitor every finished drag:
const off = subscribe(dnd, 'finish', ({ reason }) => log(reason));

// Reactive status for templates / UI:
if (status(dnd) === 'dragging') {
  showSpinner();
}
