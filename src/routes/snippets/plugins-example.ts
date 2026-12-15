const dnd = createDnd<Item>({
  resolveTarget,
  plugins: [
    pointerSensor(),
    keyboardSensor(),
    ghost({ portalTo: () => portalEl }),
    autoscroll(),
  ],
  modifiers: [restrictToAxis('y')],
});
