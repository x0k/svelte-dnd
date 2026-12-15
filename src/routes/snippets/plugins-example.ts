const dnd = createDnd<Item>({
  resolveTarget,
  plugins: [
    pointerSensor({ threshold: 4, delay: 0 }),
    keyboardSensor({ step: 24 }),
    ghost({ portalTo: () => portalEl, class: ['dragging'], zIndex: 9999 }),
    autoscroll({ edgeZone: 40, maxSpeed: 600 }),
  ],
});
