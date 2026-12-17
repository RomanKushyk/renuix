// The reminder schedule, rebuilt whole from the data at every reschedule (Derived, not stored;
// R-REM-1, R-REM-3, R-REM-5): a weekly digest and one alert per consumable, under stable ids.
import type { Coefficient } from './entities';
import type { HomeState } from './ops';
import { supplies } from './urgency';

export interface ScheduleInput {
  /** Local wall-clock now, 'YYYY-MM-DDTHH:mm' (no zone: the phone fires in its own). */
  readonly now: string;
  /** The digest's ISO 8601 weekday, 1 Monday to 7 Sunday, and its local time 'HH:mm'. */
  readonly digest: { readonly weekday: number; readonly time: string };
  /** Local time 'HH:mm' at which a per-item overdue alert fires. */
  readonly alertTime: string;
  /** Most entries to schedule, the digest included (iOS keeps 64 pending per app). */
  readonly limit: number;
}

export interface DigestReminder {
  readonly kind: 'digest';
  readonly id: string;
  /** 'YYYY-MM-DDTHH:mm', local. */
  readonly at: string;
  readonly key: 'reminder.digest';
  /** Due soon or overdue on the digest's day, most urgent first. */
  readonly consumableIds: readonly string[];
}

export interface OverdueReminder {
  readonly kind: 'overdue';
  readonly id: string;
  /** 'YYYY-MM-DDTHH:mm', local: the first day the consumable reads overdue, at the alert time. */
  readonly at: string;
  readonly key: 'reminder.overdue';
  readonly consumableId: string;
}

export type Reminder = DigestReminder | OverdueReminder;

const DAY_MS = 86_400_000;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);

// ISO 8601: 1 Monday to 7 Sunday.
const weekdayOf = (iso: string) => ((new Date(Date.parse(iso)).getUTCDay() + 6) % 7) + 1;

/** The next date, today included while its time is still ahead, on the digest's weekday. */
function digestDay({ now, digest }: ScheduleInput): string {
  const today = now.slice(0, 10);
  const day = addDays(today, (digest.weekday - weekdayOf(today) + 7) % 7);
  return `${day}T${digest.time}` <= now ? addDays(day, 7) : day;
}

/**
 * The entries to schedule: the digest first, then the alerts that turn overdue soonest. The ids
 * hold only the home or the consumable, so a rebuilt entry replaces the pending one.
 */
export function reminderSchedule(
  state: HomeState,
  coefficients: readonly Coefficient[],
  input: ScheduleInput,
): Reminder[] {
  const today = input.now.slice(0, 10);
  const day = digestDay(input);

  // The digest lists what is due on its own day, not today's: wear is derived for any date.
  const due = supplies(state, state.homeId, coefficients, day)
    .filter((s) => s.wear.status === 'overdue' || s.wear.status === 'dueSoon')
    .map((s) => s.consumable.id);
  const digest: DigestReminder[] =
    due.length > 0 && input.limit >= 1
      ? [
          {
            kind: 'digest',
            id: `digest:${state.homeId}`,
            at: `${day}T${input.digest.time}`,
            key: 'reminder.digest',
            consumableIds: due,
          },
        ]
      : [];

  // One alert on the first overdue day. An item already overdue, whose alert moment has passed,
  // is left to the digest; no data has no overdue day.
  const alerts = supplies(state, state.homeId, coefficients, today)
    .flatMap((s): OverdueReminder[] => {
      if (s.wear.overdueOn === undefined) return [];
      const at = `${s.wear.overdueOn}T${input.alertTime}`;
      if (at <= input.now) return [];
      return [
        {
          kind: 'overdue',
          id: `overdue:${s.consumable.id}`,
          at,
          key: 'reminder.overdue',
          consumableId: s.consumable.id,
        },
      ];
    })
    .sort((a, b) => compare(a.at, b.at) || compare(a.id, b.id));

  return [...digest, ...alerts.slice(0, Math.max(0, input.limit - digest.length))];
}
