import type { HomeState } from '@renuix/core';
import { layout } from '@renuix/theme';
import { createLink } from '@tanstack/react-router';
import { CornerLeftUp } from 'lucide-react';
import type { ReactNode } from 'react';
import { Icon } from '../parts/icon';
import { Path, PathStep } from '../parts/path';
import { useWindowFrom } from '../parts/window';

export const RouteStep = createLink(PathStep);

/** Over a title on a phone, to the screen it is behind; a wide window has the sidebar. That screen is
 *  not the page that is open, so it is matched whole. */
export function WayUp({
  to,
  children,
}: {
  to: '/rooms' | '/home' | '/home/settings';
  children: ReactNode;
}) {
  // Not hidden by the stylesheet alone: Back would give focus to a link nobody sees.
  if (useWindowFrom(layout.wideFrom)) return null;
  return (
    <div className="flex min-h-[44px] items-center text-small">
      <RouteStep to={to} activeOptions={{ exact: true }}>
        <Icon of={CornerLeftUp} size={16} />
        {children}
      </RouteStep>
    </div>
  );
}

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
