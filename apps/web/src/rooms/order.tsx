import { autoScrollWindowForElements } from '@atlaskit/pragmatic-drag-and-drop-auto-scroll/element';
import { attachClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/attach-closest-edge';
import { extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/extract-closest-edge';
import type { Edge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/types';
import { getReorderDestinationIndex } from '@atlaskit/pragmatic-drag-and-drop-hitbox/util/get-reorder-destination-index';
import {
  type ElementEventBasePayload,
  type ElementEventPayloadMap,
  draggable,
  dropTargetForElements,
  monitorForElements,
} from '@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter';
import { combine } from '@atlaskit/pragmatic-drag-and-drop/utils/combine';
import { setCustomNativeDragPreview } from '@atlaskit/pragmatic-drag-and-drop/utils/set-custom-native-drag-preview';
import { type HomeState, type Reorder, moveToIndex, positionOf, reorder } from '@renuix/core';
import { motion } from '@renuix/theme';
import { useQueryClient } from '@tanstack/react-query';
import {
  Component,
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react';
import { myHomeNow, type useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Grip, type To } from '../parts/grip';
import { ChangeError } from '../parts/states';
import { useChanged } from '../shell/undo';

const MOVES: readonly To[] = ['top', 'up', 'down', 'bottom'];

/** Where the dragged thing would land: at this edge of this one, as the `index`th. */
interface Landing {
  readonly id: string;
  readonly edge: Edge;
  readonly index: number;
}
/** What was refused at once: while a fast clock holds the changes, none is taken in [Web stack]. */
interface Failed {
  readonly to: Reorder;
  readonly error: string;
  readonly again: () => void;
}
type Elements = Map<string, HTMLElement>;

/** Whether a thing is where a move puts it, or gone; a move to the end has no key. */
const isDone = (state: HomeState, { nodeId, sortKey }: Reorder) =>
  sortKey === undefined
    ? !reorder(state, nodeId, 'bottom')
    : state.nodes[nodeId]!.value.sortKey === sortKey;

const Order = createContext<{
  /** Names the list, so nothing is dropped in another. */
  readonly list: string;
  readonly ids: readonly string[];
  readonly home: ReturnType<typeof useMyHome>;
  readonly isAcross: boolean;
  /** What is drawn for each thing, and the part of it that is dragged. */
  readonly things: Elements;
  readonly leads: Elements;
  readonly dragged?: string;
  readonly landing?: Landing;
  readonly failed?: Failed;
  readonly move: (how: (state: HomeState) => Reorder | null) => void;
} | null>(null);

/** Rooms, or the places on a level, which the person puts in order: `ids`, as they stand now
 *  [Forms and organising, Reordering]. */
export function InOrder({
  home,
  ids,
  isAcross = false,
  children,
}: {
  home: ReturnType<typeof useMyHome>;
  ids: readonly string[];
  /** Whether they stand side by side, so that one goes to the left of another and not over it. */
  isAcross?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const changed = useChanged();
  const list = useId();
  const region = useRef<HTMLDivElement>(null);
  const [things] = useState<Elements>(() => new Map());
  const [leads] = useState<Elements>(() => new Map());
  const moved = useRef<string>(undefined);
  const [dragged, setDragged] = useState<string>();
  const [landing, setLanding] = useState<Landing>();
  const [failed, setFailed] = useState<Failed>();
  const [said, setSaid] = useState({ text: '', times: 0 });

  function move(how: (state: HomeState) => Reorder | null) {
    const to = how(myHomeNow(queryClient));
    if (to) put(to);
  }
  function put(to: Reorder) {
    const done = home.change((base) => ({ ...base, ...to }));
    if (!done.ok) {
      // To the same place: the held ones come back first, and "up" would be up from where they put it.
      const again = () => {
        home.retry();
        put(to);
      };
      return setFailed({ to, error: done.error, again });
    }
    setFailed(undefined);
    changed();
    moved.current = to.nodeId;
    const now = myHomeNow(queryClient);
    const at = positionOf(now, to.nodeId);
    if (!at) return;
    const text = t.order.now(now.nodes[to.nodeId]!.value.name, at.position, at.of);
    setSaid(({ times }) => ({ text, times: times + 1 }));
  }
  useEffect(() => {
    if (!failed) return;
    // Let go far from where it stays, it would seem that nothing happened. The words are under it.
    const thing = things.get(failed.to.nodeId);
    leads.get(failed.to.nodeId)?.scrollIntoView({ block: 'nearest' });
    thing?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' });
  }, [failed, things, leads]);

  const landingOf = ({ source, location }: ElementEventBasePayload): Landing | undefined => {
    const over = location.current.dropTargets.find(({ data }) => data.id !== undefined);
    const edge = over && extractClosestEdge(over.data);
    if (!edge) return undefined;
    const id = over.data.id as string;
    const startIndex = ids.indexOf(source.data.id as string);
    const index = getReorderDestinationIndex({
      startIndex,
      indexOfTarget: ids.indexOf(id),
      closestEdgeOfTarget: edge,
      axis: isAcross ? 'horizontal' : 'vertical',
    });
    return index === startIndex ? undefined : { id, edge, index };
  };
  const follow = useEffectEvent((drag: ElementEventBasePayload) => {
    const next = landingOf(drag);
    setLanding((was) => (was?.id === next?.id && was?.edge === next?.edge ? was : next));
  });
  const drop = useEffectEvent((drag: ElementEventBasePayload) => {
    setDragged(undefined);
    setLanding(undefined);
    // Ended by Escape, or let go outside the list, it is over nothing.
    const to = landingOf(drag);
    const id = drag.source.data.id as string;
    if (to) move((state) => moveToIndex(state, id, to.index));
    (drag.source.dragHandle as HTMLElement).focus({ preventScroll: true });
  });
  useEffect(() => {
    const isOurs = ({ source }: Pick<ElementEventBasePayload, 'source'>) =>
      source.data.list === list;
    return combine(
      dropTargetForElements({ element: region.current!, canDrop: isOurs }),
      monitorForElements({
        canMonitor: isOurs,
        onDragStart: ({ source }) => setDragged(source.data.id as string),
        onDrag: (drag) => follow(drag),
        onDropTargetChange: (drag) => follow(drag),
        onDrop: (drag) => drop(drag),
      }),
      autoScrollWindowForElements({ canScroll: isOurs }),
    );
  }, [list]);

  return (
    <Order value={{ list, ids, home, isAcross, things, leads, dragged, landing, failed, move }}>
      <div ref={region}>
        <Slide ids={ids} things={things} leads={leads} moved={moved}>
          {children}
        </Slide>
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {/* Put in anew each time, or the same words said twice would be read once. */}
        <span key={said.times}>{said.text}</span>
      </p>
    </Order>
  );
}

interface SlideProps {
  readonly ids: readonly string[];
  readonly things: Elements;
  readonly leads: Elements;
  /** What the person has just moved: it stays in sight, and over those it goes past. */
  readonly moved: RefObject<string | undefined>;
  readonly children: ReactNode;
}
type Places = ReadonlyMap<string, { readonly x: number; readonly y: number }>;

/** Things slide from where they stood to where they stand. Where they stood is asked for right before
 *  the page changes, which only a class can do. */
class Slide extends Component<SlideProps> {
  playing = new Map<string, Animation>();

  // From the top of the page, for it may be scrolled in between.
  places(): Places {
    return new Map(
      [...this.props.things].map(([id, thing]) => {
        const { left, top } = thing.getBoundingClientRect();
        return [id, { x: left + window.scrollX, y: top + window.scrollY }];
      }),
    );
  }

  override getSnapshotBeforeUpdate({ ids: was }: SlideProps): Places | null {
    const { ids } = this.props;
    const isReordered =
      was.length === ids.length &&
      was.some((id, i) => id !== ids[i]) &&
      was.every((id) => ids.includes(id));
    return isReordered ? this.places() : null;
  }

  override componentDidUpdate(_was: SlideProps, _state: unknown, from: Places | null) {
    if (!from) return;
    const { things, leads, moved } = this.props;
    // One that is still on its way would be measured where it is drawn, not where it stands.
    this.playing.forEach((animation) => animation.cancel());
    this.playing.clear();
    const { current: movedId } = moved;
    moved.current = undefined;
    if (movedId !== undefined) leads.get(movedId)?.scrollIntoView({ block: 'nearest' });
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [id, to] of this.places()) {
      const x = from.get(id)!.x - to.x;
      const y = from.get(id)!.y - to.y;
      if (x === 0 && y === 0) continue;
      const zIndex = id === movedId ? 1 : 0;
      // jsdom plays nothing.
      const animation = things.get(id)!.animate?.(
        [
          { translate: `${x}px ${y}px`, zIndex },
          { translate: '0px 0px', zIndex },
        ],
        { duration: motion.part.in, easing: `cubic-bezier(${motion.enter.join()})` },
      );
      if (animation) this.playing.set(id, animation);
    }
  }

  override render() {
    return this.props.children;
  }
}

/** One of them, and the line at its edge while another would land there. */
export function Ordered({
  as: Tag = 'div',
  id,
  lines,
  className = '',
  children,
}: {
  as?: 'div' | 'li';
  id: string;
  /** Where the line stands at each edge: in the middle of the gap. */
  lines: Partial<Record<Edge, string>>;
  className?: string;
  children: ReactNode;
}) {
  const { list, isAcross, things, dragged, landing } = useContext(Order)!;
  const thing = useRef<HTMLDivElement & HTMLLIElement>(null);
  useEffect(() => {
    const element = thing.current!;
    things.set(id, element);
    return combine(
      () => things.delete(id),
      dropTargetForElements({
        element,
        canDrop: ({ source }) => source.data.list === list,
        getData: ({ input }) =>
          attachClosestEdge(
            { id },
            { element, input, allowedEdges: isAcross ? ['left', 'right'] : ['top', 'bottom'] },
          ),
        // Over the gap after it, where the line is, it is still the one.
        getIsSticky: () => true,
      }),
    );
  }, [id, list, isAcross, things]);
  return (
    <Tag
      ref={thing}
      className={`relative press-motion ${dragged === id ? 'opacity-40' : ''} ${className}`}
    >
      {children}
      {landing?.id === id && (
        <span
          aria-hidden
          className={`pointer-events-none absolute z-1 rounded-[1px] bg-accent ${isAcross ? 'inset-y-0 w-[2px]' : 'inset-x-0 h-[2px]'} ${lines[landing.edge]}`}
        />
      )}
    </Tag>
  );
}

/** The grip of a thing, for the part of it that is dragged, and what there is to say of a move that
 *  was refused at once. Alone, it has no grip. */
export function useGrip(id: string) {
  const { list, ids, home, leads, failed, move } = useContext(Order)!;
  const { state } = home;
  const lead = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const isAlone = ids.length < 2;
  useEffect(() => {
    if (isAlone) return;
    const element = lead.current!;
    leads.set(id, element);
    return combine(
      () => leads.delete(id),
      draggable({
        element,
        dragHandle: grip.current!,
        getInitialData: () => ({ list, id }),
        onGenerateDragPreview: (drag) => lift(element, drag),
      }),
    );
  }, [isAlone, id, list, leads]);
  return {
    lead,
    grip: !isAlone && (
      <Grip
        ref={grip}
        name={state.nodes[id]!.value.name}
        moves={MOVES.filter((to) => reorder(state, id, to))}
        onMove={(to) => move((now) => reorder(now, id, to))}
      />
    ),
    // One that is held says the same of itself, and brings this one with it when it is the same.
    note: failed?.to.nodeId === id && !home.said(id) && !isDone(state, failed.to) && (
      <ChangeError change="moved" error={failed.error} onStep={failed.again} />
    ),
  };
}

/** Wider or taller than this, Windows fades the picture under the pointer almost away. */
const WIDEST = 280;
/** Left round the copy, or its shadow is cut. */
const ROOM = 16;

/** The picture under the pointer: a copy of what is dragged, lifted, held where its grip was taken. */
function lift(
  lead: HTMLElement,
  { location, source, nativeSetDragImage }: ElementEventPayloadMap['onGenerateDragPreview'],
) {
  const taken = source.dragHandle!.getBoundingClientRect();
  const { clientX, clientY } = location.current.input;
  setCustomNativeDragPreview({
    nativeSetDragImage,
    // The copy is narrower, so its grip may be elsewhere in it.
    getOffset: ({ container }) => {
      const all = container.getBoundingClientRect();
      const grip = container.querySelector('[aria-haspopup="menu"]')!.getBoundingClientRect();
      return {
        x: grip.left - all.left + clientX - taken.left,
        y: grip.top - all.top + clientY - taken.top,
      };
    },
    render({ container }) {
      const copy = document.createElement('div');
      copy.className =
        'rounded-card border border-hairline bg-floating shadow-floating has-[h2]:py-12 motion-reduce:bg-card motion-reduce:shadow-none';
      copy.style.width = `${Math.min(lead.offsetWidth, WIDEST - 2 * ROOM)}px`;
      copy.append(lead.cloneNode(true));
      container.style.padding = `${ROOM}px`;
      container.append(copy);
    },
  });
}
