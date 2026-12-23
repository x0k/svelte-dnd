import type {
  DragDriver,
  KeyGesture,
  PointerId,
  StopReason,
} from '../../core/index.js';
import type { Point } from '../../helpers/collision.js';
import type { Identified } from '../../helpers/list.js';

/**
 * Position of a dragged item inside a structured navigation target (e.g. a
 * sortable list). `position` is 1-based and `count` is the total number of
 * items in the destination after the move.
 */
export interface KeyboardPosition {
  position: number;
  count: number;
  /** Droppable id representing the destination list/zone, if any. */
  targetId?: string;
  /** Fallback label for the destination when no element label is found. */
  targetLabel?: string;
}

/** Operation view passed to a keyboard navigation adapter at pickup. */
export interface KeyboardNavigationOperation {
  readonly pointerId: PointerId;
  readonly sourceId: string;
  /** Initial pointer point: the center of the source element at pickup. */
  readonly point: Point;
  /** Move the operation's pointer to a new point. */
  moveTo(point: Point): void;
}

/** Handle for one active drag owned by a keyboard navigation adapter. */
export interface KeyboardNavigationHandle {
  /**
   * Handle a key press during an active drag. Return `true` when the key
   * was recognized and consumed (the sensor prevents default and stops
   * propagation). The sensor calls this for every non-Escape/drop key.
   */
  onKeyDown(gesture: KeyGesture<unknown>): boolean;
  /** Current position, for position-aware announcements. */
  describe?(): KeyboardPosition | undefined;
  /** Called once when the drag finishes. */
  onFinish?(reason: StopReason): void;
}

/**
 * Ordered siblings sharing a roving tabindex stop (e.g. one sortable list):
 * one item has `tabindex="0"`, the rest `-1`, reached with arrows/Home/End
 * while no drag is active.
 */
export interface KeyboardRovingGroup {
  /** Stable identity of the group within the navigation adapter (e.g. list id). */
  readonly key: string;
  /** Ordered draggable ids currently in the group. */
  readonly ids: readonly string[];
}

/**
 * Keyboard navigation adapter for draggables: resolves pickup eligibility,
 * optional roving tabindex groups, and handles movement keys during an active
 * drag (e.g. the `pointerNavigation` or `sortableKeyboard` recipes).
 */
export interface KeyboardNavigation {
  /** Whether keyboard dragging is currently disabled for this draggable. */
  isDisabled?(draggable: Identified<string>): boolean;
  /** Roving tabindex group for the draggable, when supported. */
  rovingGroup?(draggable: Identified<string>): KeyboardRovingGroup | undefined;
  /**
   * What this navigation moves: `'source'` moves the real dragged element
   * in the DOM, while `'point'` moves only the operation point.
   * Geometry-sensitive plugins use it to choose between source bounds and
   * pointer bounds.
   */
  readonly driver: DragDriver;
  start(op: KeyboardNavigationOperation): KeyboardNavigationHandle | undefined;
}

/**
 * Resolves keyboard navigation for draggables (e.g. `pointerNavigation()`
 * for virtual-pointer movement, or a `sortableKeyboard` recipe shared
 * with its plugin and the sensor from user space).
 */
export interface KeyboardNavigationSource {
  navigationOf(draggable: Identified<string>): KeyboardNavigation | undefined;
}
export interface PointerNavigationOptions {
  /** Pixels per arrow press (×4 with Shift). @default 24 */
  step?: number;
}

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/**
 * Virtual-pointer keyboard navigation: arrow keys move the drag point by
 * `step` pixels (×4 with Shift). Pass it to `keyboardSensor({ navigation })`
 * for plain draggables; omit it to keep virtual-pointer movement out of the
 * bundle. The operation uses the `'point'` driver: autoscroll, ghost clones
 * and other geometry-sensitive plugins follow the virtual pointer rather than
 * the stationary source element.
 */
export function pointerNavigation(
  options: PointerNavigationOptions = {}
): KeyboardNavigationSource {
  const step = $derived(options.step ?? 24);
  const navigation: KeyboardNavigation = {
    driver: 'point',
    start(op) {
      const point = { x: op.point.x, y: op.point.y };
      return {
        onKeyDown(gesture) {
          if (!ARROWS.includes(gesture.key)) {
            return false;
          }
          const delta = step * (gesture.shiftKey ? 4 : 1);
          if (gesture.key === 'ArrowLeft') point.x -= delta;
          else if (gesture.key === 'ArrowRight') point.x += delta;
          else if (gesture.key === 'ArrowUp') point.y -= delta;
          else point.y += delta;
          op.moveTo(point);
          return true;
        },
      };
    },
  };
  return {
    navigationOf: () => navigation,
  };
}
