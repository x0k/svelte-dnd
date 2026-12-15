import { createDnd } from '#lib/index.js';
import { resolveTarget } from '#lib/targeting.js';

const dnd = createDnd({
  resolveTarget: (dnd, op) => {
    const candidate = resolveTarget(dnd, op); // default strategy
    return isForbidden(candidate) ? undefined : candidate;
  },
});
