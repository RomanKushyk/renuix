import type { Dict } from '../i18n/messages';

interface Refusal {
  readonly why: keyof Dict['refusal']['why'];
  /** What the person can do next. */
  readonly step: keyof Dict['refusal']['step'];
  /** The change never reached the server, so nothing was undone. */
  readonly unsaved?: true;
  /** Nothing was undone, and the reason says it all. */
  readonly alone?: true;
}

const APP_FAULT = { why: 'app', step: 'tryAgain' } as const;
const IN_ITSELF = { why: 'inItself', step: 'choosePlace' } as const;

/** Every key core or the API can refuse a change with; scripts/refusal-words.test.ts holds it whole.
 *  `lost` is the page's own: stored, in a place deleted on another device (src/home/outbox.ts). */
export const REFUSALS: Readonly<Record<string, Refusal>> = {
  'op.stampAhead': { why: 'clock', step: 'tryAgain' },
  'nesting.ownParent': IN_ITSELF,
  'nesting.ownDescendant': IN_ITSELF,
  'nesting.itemNeedsRoom': { why: 'needsRoom', step: 'choosePlace' },
  'nesting.roomOnlyUnderHome': { why: 'roomInside', step: 'choosePlace' },
  'nesting.consumableHasNoChildren': { why: 'holdsNothing', step: 'choosePlace' },
  'op.parentNotFound': { why: 'noPlace', step: 'choosePlace' },
  'lost.added': { why: 'placeGone', step: 'choosePlace' },
  'lost.moved': { why: 'targetGone', step: 'choosePlace', alone: true },
  'op.homeNotFound': { why: 'noHome', step: 'refresh' },
  'op.targetNotFound': { why: 'noRecord', step: 'refresh' },
  'op.tooLarge': { why: 'tooLong', step: 'edit' },
  'op.unstorableText': { why: 'badCharacter', step: 'edit' },
  'ean.invalidCheckDigit': { why: 'barcode', step: 'edit' },
  'date.yearZero': { why: 'noDate', step: 'edit' },
  'date.inFuture': { why: 'dayToCome', step: 'edit' },
  'interval.unitNotSupported': { why: 'onlyDays', step: 'edit' },
  'op.invalid': APP_FAULT,
  'op.invalidEntity': APP_FAULT,
  'op.fieldNotWritable': APP_FAULT,
  'op.idTaken': APP_FAULT,
  'coefficients.duplicate': APP_FAULT,
  'stamp.invalidTime': APP_FAULT,
  'api.requestInvalid': APP_FAULT,
  'api.notAMember': { why: 'noAccess', step: 'refresh' },
  'api.unavailable': { why: 'noAnswer', step: 'tryAgain', unsaved: true },
  'auth.sessionExpired': { why: 'sessionEnded', step: 'signIn', unsaved: true },
};

/** A key this version does not know came from a newer server: the words ask to update the app. */
export const refusalOf = (key: string): Refusal =>
  Object.hasOwn(REFUSALS, key) ? REFUSALS[key]! : APP_FAULT;
