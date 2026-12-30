// Pure domain layer shared by the mobile app and, later, the web app and backend.
// No platform imports here: it returns data and keys, never UI text.

/** Where an item sits, outermost first: closet > nightstand > filter > cartridge. */
export type ItemPath = readonly string[];

export const PATH_SEPARATOR = ' › ';

export function formatItemPath(path: ItemPath): string {
  return path.join(PATH_SEPARATOR);
}

export * from './entities';
export * from './currency';
export * from './nesting';
export * from './hlc';
export * from './ops';
export * from './tree';
export * from './wear';
export * from './replacements';
export * from './urgency';
export * from './reminders';
export * from './export';
