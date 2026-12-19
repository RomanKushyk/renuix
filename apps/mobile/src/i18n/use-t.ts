import { useLocales } from 'expo-localization';
import { type Dict, dictionaryOf } from './messages';

/** The whole dictionary rather than a lookup by key, so a mistyped key does not compile. */
export const useT = (): Dict => dictionaryOf(useLocales());
