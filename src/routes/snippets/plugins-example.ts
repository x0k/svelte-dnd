import { createDnd } from '#lib/index.js';
import { autoscroll } from '#lib/plugins/autoscroll.js';
import { ghost } from '#lib/plugins/ghost.js';
import { keyboardSensor } from '#lib/plugins/keyboard-sensor.js';
import { pointerSensor } from '#lib/plugins/pointer-sensor.js';
import { resolveTarget } from '#lib/targeting.js';

const dnd = createDnd<Item>({
  resolveTarget,
  plugins: [
    pointerSensor({ threshold: 4, delay: 0 }),
    keyboardSensor({ step: 24 }),
    ghost({ portalTo: () => portalEl, class: ['dragging'], zIndex: 9999 }),
    autoscroll({ edgeZone: 40, maxSpeed: 600 }),
  ],
});
