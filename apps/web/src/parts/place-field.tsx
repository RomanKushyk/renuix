import { type HomeState, type NodeKind, formatItemPath, placesFor } from '@renuix/core';
import { useMemo } from 'react';
import { useT } from '../i18n/use-t';
import type { On, Said } from './field';
import { SearchField } from './search-field';
import { NotLoaded } from './states';

export interface Place {
  readonly id: string;
  readonly name: string;
  /** The names of the levels above it, the room first. */
  readonly way: readonly string[];
}

export type Places =
  readonly Place[] | 'loading' | { readonly error: string; readonly onAgain: () => void };

/** Where this thing can stand, in the home's own order. */
export const placesOf = (state: HomeState, thing: { kind: NodeKind; id?: string }): Place[] =>
  placesFor(state, thing).map(({ place: { id, name }, path }) => ({
    id,
    name,
    way: path.map((level) => state.nodes[level]!.value.name),
  }));

const isList = (places: Places): places is readonly Place[] => Array.isArray(places);
const NOWHERE: readonly Place[] = [];

/** Where a thing stands, and how it moves [Forms and organising, The place field]. */
export function PlaceField({
  places,
  value,
  ...field
}: Said & {
  label: string;
  /** The id of the place, or nothing yet. */
  value: string;
  onChange: (id: string) => void;
  places: Places;
  on?: On;
}) {
  const t = useT();
  const list = isList(places) ? places : NOWHERE;
  const rows = useMemo(() => list.map((place) => ({ ...place, words: [place.name] })), [list]);
  const now = list.find(({ id }) => id === value);
  return (
    <SearchField
      {...field}
      value={value}
      shown={now && formatItemPath([...now.way, now.name])}
      rows={rows}
      draw={({ name, way }) => (
        <span className="min-w-0 grow wrap-anywhere">
          {name}
          {way.length > 0 && (
            <span className="block text-small text-muted">{formatItemPath(way)}</span>
          )}
        </span>
      )}
      none={t.noSuchPlace}
      instead={
        isList(places) ? undefined : places === 'loading' ? (
          <PlaceShapes />
        ) : (
          <div className="p-12">
            <NotLoaded error={places.error} older={false} onStep={places.onAgain} />
          </div>
        )
      }
    />
  );
}

/** Four rows, each a name and its way. */
const PlaceShapes = () => (
  <>
    <p role="status" className="sr-only">
      {useT().loading}
    </p>
    <div aria-hidden className="breathe">
      {['w-[56%]', 'w-[38%]', 'w-[62%]', 'w-[46%]'].map((width) => (
        <div key={width} className="px-12 py-8">
          <div className="flex h-(--text-body--line-height) items-center">
            <div className={`h-12 rounded-[4px] bg-hairline ${width}`} />
          </div>
          <div className="flex h-(--text-small--line-height) items-center">
            <div className="h-8 w-[29%] rounded-[4px] bg-hairline" />
          </div>
        </div>
      ))}
    </div>
  </>
);
