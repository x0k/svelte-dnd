import { createDnd, status, subscribe } from '#lib/index.js';
import { pointerSensor } from '#lib/plugins/pointer-sensor.js';
import { resolveTarget } from '#lib/targeting.js';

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
