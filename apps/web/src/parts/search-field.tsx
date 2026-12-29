import { useCombobox } from 'downshift';
import { Check, ChevronDown, Search } from 'lucide-react';
import { type FocusEvent, type ReactNode, useId, useState } from 'react';
import { useLanguage } from '../i18n/use-t';
import { FILLS, INPUT, type On, type Said, Under, describedBy, edgeOf } from './field';
import { Icon } from './icon';

interface Row {
  readonly id: string;
  /** What is searched, in any case. */
  readonly words: readonly string[];
}

interface Searched<Item extends Row> {
  label: string;
  /** What the search is called, when that is not the label. */
  find?: string;
  value: string;
  rows: readonly Item[];
  onChange: (id: string) => void;
  /** A row as it is drawn; the one in use has `check` after it. */
  draw: (row: Item) => ReactNode;
  /** Said when no row is left. */
  none: string;
  /** In the rows' place while there are none to search. */
  instead?: ReactNode;
  /** From 768 the list lies over what follows, where that would jump. */
  over?: boolean;
  on?: On;
}

/** One of many. Pressed, it becomes a search with the list under it
 *  [Forms and organising, The place field]. */
export function SearchField<Item extends Row>({
  shown,
  readOnly,
  error,
  hint,
  ...search
}: Searched<Item> &
  Said & {
    /** What stands in it while it is closed. */
    shown: ReactNode;
    readOnly?: boolean;
  }) {
  const { label, value, onChange, on = 'card' } = search;
  const id = useId();
  // Left by Tab or by a press elsewhere, it does not take focus back.
  const [state, setState] = useState<'open' | 'closed' | 'left'>('left');
  const description = describedBy(id, { error, hint });
  return (
    <div className="flex flex-col gap-8">
      <label id={`${id}-label`} htmlFor={id} className="w-fit text-small text-muted">
        {label}
      </label>
      {state === 'open' ? (
        <OpenSearch
          {...search}
          description={description}
          onClose={(next, isLeft) => {
            setState(isLeft ? 'left' : 'closed');
            if (next !== value) onChange(next);
          }}
        />
      ) : (
        <button
          type="button"
          id={id}
          autoFocus={state === 'closed'}
          aria-labelledby={`${id}-label ${id}-value`}
          aria-describedby={description}
          aria-haspopup="listbox"
          aria-expanded={false}
          // A button cannot be `aria-invalid`, and the form looks for what is wrong.
          data-invalid={error ? true : undefined}
          onClick={() => {
            if (!readOnly) setState('open');
          }}
          className={`flex items-center justify-between gap-12 py-8 text-left ${edgeOf(error)} ${INPUT} ${FILLS[on]}`}
        >
          <span id={`${id}-value`} className="min-w-0 wrap-anywhere">
            {shown}
          </span>
          <Icon of={ChevronDown} size={18} />
        </button>
      )}
      <Under id={id} error={error} hint={hint} />
    </div>
  );
}

const { InputBlur, InputChange, InputClick } = useCombobox.stateChangeTypes;

const wholeOf = (part: Element) => part.closest('[data-search]')!;
/** Whether the focus goes from one part of the search to another. */
const staysInside = ({ currentTarget, relatedTarget }: FocusEvent) =>
  wholeOf(currentTarget).contains(relatedTarget);
const reveal = (whole: HTMLElement | null) => whole?.scrollIntoView({ block: 'nearest' });

function OpenSearch<Item extends Row>({
  label,
  find = label,
  value,
  rows,
  draw,
  none,
  instead,
  over = false,
  on = 'card',
  description,
  onClose,
}: Omit<Searched<Item>, 'onChange'> & {
  description: string | undefined;
  onClose: (id: string, isLeft: boolean) => void;
}) {
  const language = useLanguage();
  const [typed, setTyped] = useState('');
  const wanted = typed.trim().toLocaleLowerCase(language);
  const found = rows.filter(({ words }) =>
    words.some((text) => text.toLocaleLowerCase(language).includes(wanted)),
  );
  const used = rows.findIndex(({ id }) => id === value);
  const { getInputProps, getMenuProps, getItemProps, highlightedIndex } = useCombobox({
    items: found,
    itemToString: (item) => item?.words[0] ?? '',
    itemToKey: (item) => item?.id,
    isOpen: true,
    inputValue: typed,
    initialSelectedItem: rows[used],
    initialHighlightedIndex: used,
    stateReducer(state, { type, changes }) {
      // Tab would choose the row that is marked, which the person may only have passed.
      if (type === InputBlur) return { ...changes, selectedItem: state.selectedItem };
      if (type === InputChange) return { ...changes, highlightedIndex: 0 };
      return type === InputClick ? state : changes;
    },
    onIsOpenChange: ({ type, selectedItem }) =>
      onClose(selectedItem?.id ?? value, type === InputBlur),
  });

  // The whole surface is Downshift's list, or a press on what stands in the rows' place would close it.
  const { ref: surface, ...menu } = getMenuProps({ 'aria-label': label });

  return (
    <div ref={over ? undefined : reveal} data-search className="relative">
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-16 flex items-center text-muted">
          <Icon of={Search} size={18} />
        </span>
        <input
          {...getInputProps({
            'aria-label': find,
            'aria-describedby': description,
            onChange: ({ currentTarget }) => setTyped(currentTarget.value),
            onBlur: (event: FocusEvent) => {
              if (staysInside(event))
                Object.assign(event.nativeEvent, { preventDownshiftDefault: true });
            },
            // With nothing found there is no row to name.
            ...(found.length === 0 && { 'aria-activedescendant': '' }),
          })}
          className={`border border-edge pr-16 pl-[calc(28px+1.125rem)] ${INPUT} ${FILLS[on]}`}
        />
      </div>
      <div
        ref={surface}
        className={`fade-part mt-8 rounded-[15px] border border-hairline bg-floating p-4 shadow-floating ${over ? 'wide:absolute wide:inset-x-0 wide:top-full wide:z-10' : ''}`}
        onKeyDown={({ key }) => {
          if (key === 'Escape') onClose(value, false);
        }}
        // The words take no focus, and a button goes as the rows are asked for again.
        onClick={({ currentTarget }) => wholeOf(currentTarget).querySelector('input')!.focus()}
        onBlur={(event) => {
          // The focus is still there when it is the window that was left.
          if (!staysInside(event) && document.activeElement !== event.target) onClose(value, true);
        }}
      >
        <ul
          {...menu}
          // Chrome makes a stop for Tab of whatever scrolls.
          tabIndex={-1}
          className="max-h-[16.5rem] overflow-y-auto overscroll-contain rounded-[11px] [scrollbar-color:var(--color-muted)_transparent] [scrollbar-width:thin]"
        >
          {found.map((item, index) => {
            const isUsed = item.id === value;
            return (
              <li
                key={item.id}
                {...getItemProps({ item, index, 'aria-selected': isUsed })}
                className={`flex min-h-[44px] cursor-default items-center gap-12 rounded-[11px] px-12 py-8 text-body ${isUsed ? 'font-strong' : ''} ${index === highlightedIndex ? 'bg-ink/8' : ''}`}
              >
                {draw(item)}
                <span className="w-[1rem] shrink-0">{isUsed && <Icon of={Check} size={16} />}</span>
              </li>
            );
          })}
        </ul>
        {instead}
        <p
          role="status"
          className={found.length === 0 && !instead ? 'p-12 text-body text-muted' : ''}
        >
          {found.length === 0 && !instead && none}
        </p>
      </div>
    </div>
  );
}
