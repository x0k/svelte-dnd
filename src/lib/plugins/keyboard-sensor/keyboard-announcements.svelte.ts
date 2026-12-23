import type { AnyPlatform, CreateAnnouncer, Dnd } from '../../core/index.js';

/** Which key(s) pick up and drop a keyboard drag. */
export type KeyboardTrigger = 'space' | 'enter' | 'space_or_enter';

export interface KeyboardPickUpContext {
  itemLabel: string;
  trigger: KeyboardTrigger;
}

export interface KeyboardOverTargetContext {
  itemLabel: string;
  targetLabel: string;
}

export interface KeyboardNoTargetContext {
  itemLabel: string;
}

export interface KeyboardMoveContext {
  itemLabel: string;
  /** 1-based position of the dragged item in its destination list. */
  position: number;
  /** Total items in the destination list after the move. */
  count: number;
  /** Destination list/zone label, when known. */
  listLabel?: string;
}

export interface KeyboardFinishContext {
  itemLabel: string;
  /** Label of the resolved target droppable, when there is one. */
  targetLabel?: string;
  /** 1-based position at drop (structured navigation only). */
  position?: number;
  /** Total destination items at drop (structured navigation only). */
  count?: number;
  /** Destination list/zone label, when known. */
  listLabel?: string;
}

export interface KeyboardDisabledContext {
  itemLabel: string;
}

/**
 * Per-installation keyboard announcement hooks: message generation and
 * speaking through a strategy-owned announcer. Omitting `announce` from
 * `keyboardSensor` keeps announcements and live-region code out of the bundle.
 */
export interface KeyboardAnnouncements extends Disposable {
  pickUp(context: KeyboardPickUpContext): string;
  overTarget(context: KeyboardOverTargetContext): string;
  noTarget(context: KeyboardNoTargetContext): string;
  movedToPosition(context: KeyboardMoveContext): string;
  dropped(context: KeyboardFinishContext): string;
  cancelled(context: KeyboardFinishContext): string;
  disabled(context: KeyboardDisabledContext): string;
  /** Speak an announcement through the strategy's own announcer. */
  announce(message: string): void;
}

/**
 * Announcement strategy passed as `keyboardSensor({ announce })`, e.g.
 * `keyboardAnnouncements({ createAnnouncer })`. The sensor installs it once
 * so each installation owns its announcer.
 */
export type KeyboardAnnouncementStrategy = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
) => KeyboardAnnouncements;

/** A translatable keyboard announcement: a static string or a formatter. */
export type KeyboardMessage<Context> = string | ((context: Context) => string);

export interface KeyboardMessages {
  pickUp: KeyboardMessage<KeyboardPickUpContext>;
  overTarget: KeyboardMessage<KeyboardOverTargetContext>;
  noTarget: KeyboardMessage<KeyboardNoTargetContext>;
  movedToPosition: KeyboardMessage<KeyboardMoveContext>;
  dropped: KeyboardMessage<KeyboardFinishContext>;
  cancelled: KeyboardMessage<KeyboardFinishContext>;
  disabled: KeyboardMessage<KeyboardDisabledContext>;
}

export interface KeyboardAnnouncementsOptions {
  /**
   * Creates the announcer that speaks messages (for example `createAnnouncer`
   * from `@x0k/svelte-dnd/platforms/dom/announcer`). The strategy owns and
   * disposes it.
   */
  createAnnouncer: CreateAnnouncer;
  /** Override any announcement text or formatter. */
  messages?: Partial<KeyboardMessages>;
}

const DEFAULT_MESSAGES: KeyboardMessages = {
  pickUp: ({ itemLabel, trigger }) =>
    `Picked up ${itemLabel}. Use arrow keys to move, ${triggerPhrase(trigger)} to drop, Escape to cancel.`,
  overTarget: ({ targetLabel }) => `Over ${targetLabel}`,
  noTarget: 'No target',
  movedToPosition: ({ itemLabel, position, count, listLabel }) =>
    `Moved ${itemLabel} to position ${position} of ${count}${listLabel ? ` in ${listLabel}` : ''}`,
  dropped: ({ itemLabel, targetLabel, position, count, listLabel }) => {
    if (position !== undefined) {
      return `Dropped ${itemLabel} at position ${position} of ${count}${listLabel ? ` in ${listLabel}` : ''}`;
    }
    return targetLabel
      ? `Dropped ${itemLabel} on ${targetLabel}`
      : `Dropped ${itemLabel}`;
  },
  cancelled: ({ itemLabel, targetLabel }) =>
    targetLabel
      ? `Cancelled ${itemLabel} over ${targetLabel}`
      : `Cancelled ${itemLabel}`,
  disabled: ({ itemLabel }) => `${itemLabel} is disabled`,
};

function triggerPhrase(trigger: KeyboardTrigger): string {
  switch (trigger) {
    case 'space':
      return 'Space';
    case 'enter':
      return 'Enter';
    default:
      return 'Space or Enter';
  }
}

type ContextOf<Key extends keyof KeyboardMessages> =
  KeyboardMessages[Key] extends KeyboardMessage<infer Context>
    ? Context
    : never;

function renderMessage<Key extends keyof KeyboardMessages>(
  overrides: Partial<KeyboardMessages> | undefined,
  key: Key,
  context: ContextOf<Key>
): string {
  const message = (overrides?.[key] ??
    DEFAULT_MESSAGES[key]) as KeyboardMessage<ContextOf<Key>>;
  return typeof message === 'string' ? message : message(context);
}

/**
 * Creates the built-in English keyboard announcement strategy with
 * translatable messages and a strategy-owned announcer created through
 * `createAnnouncer`. Pass it to `keyboardSensor({ announce })`.
 */
export function keyboardAnnouncements(
  options: KeyboardAnnouncementsOptions
): KeyboardAnnouncementStrategy {
  return () => {
    const announcer = options.createAnnouncer();
    const messages = $derived(options.messages);
    return {
      pickUp: (context) => renderMessage(messages, 'pickUp', context),
      overTarget: (context) => renderMessage(messages, 'overTarget', context),
      noTarget: (context) => renderMessage(messages, 'noTarget', context),
      movedToPosition: (context) =>
        renderMessage(messages, 'movedToPosition', context),
      dropped: (context) => renderMessage(messages, 'dropped', context),
      cancelled: (context) => renderMessage(messages, 'cancelled', context),
      disabled: (context) => renderMessage(messages, 'disabled', context),
      announce(message) {
        announcer.announce(message);
      },
      [Symbol.dispose]() {
        announcer[Symbol.dispose]();
      },
    };
  };
}
