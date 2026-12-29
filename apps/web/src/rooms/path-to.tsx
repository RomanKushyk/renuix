import type { HomeState } from '@renuix/core';
import { createLink } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Path, PathStep } from '../parts/path';

export const RouteStep = createLink(PathStep);

/** The levels over the last of `levels`, each opening as it is (R-TREE-3). */
export const PathTo = ({
  levels,
  state,
  under,
}: {
  levels: readonly string[];
  state: HomeState;
  under?: HTMLElement | null;
}) => (
  <Path
    levels={levels
      .slice(0, -1)
      .map((id) => ({ id, name: state.nodes[id]!.value.name, href: `/rooms/${id}` }))}
    under={under}
    step={({ id }, children: ReactNode) => (
      <RouteStep to="/rooms/$nodeId" params={{ nodeId: id }}>
        {children}
      </RouteStep>
    )}
  />
);
