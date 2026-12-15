import { insertionIndex, layoutRect } from '#lib/collision.js';

const rect = layoutRect(el);
const index = insertionIndex(point, rects, 'y');
