import { useCombobox } from 'downshift';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { currencies, currencyIn } from '../currencies';
import { useLanguage, useT } from '../i18n/use-t';
import { FILLS, INPUT, type On } from './field';
import { Icon } from './icon';

/** Pressed, it becomes a search with the list under it [Forms and organising, The place field]. */
export function CurrencyField({
  value,
  onChange,
  on = 'card',
  readOnly,
}: {
  value: string;
  onChange: (code: string) => void;
  on?: On;
  readOnly?: boolean;
}) {
  const { currency: t } = useT();
  const language = useLanguage();
  const id = useId();
  // Left by Tab or by a press elsewhere, it does not take focus back.
  const [state, setState] = useState<'open' | 'closed' | 'left'>('left');
  return (
    <div className="flex flex-col gap-8">
      <label id={`${id}-label`} htmlFor={id} className="w-fit text-small text-muted">
        {t.label}
      </label>
      {state === 'open' ? (
        <CurrencySearch
          value={value}
          on={on}
          onClose={(code, isLeft) => {
            setState(isLeft ? 'left' : 'closed');
            onChange(code);
          }}
        />
      ) : (
        <button
          type="button"
          id={id}
          autoFocus={state === 'closed'}
          aria-labelledby={`${id}-label ${id}-value`}
          aria-haspopup="listbox"
          aria-expanded={false}
          onClick={() => {
            if (!readOnly) setState('open');
          }}
          className={`flex items-center justify-between gap-12 border border-edge px-16 py-8 text-left ${INPUT} ${FILLS[on]}`}
        >
          <span id={`${id}-value`} className="min-w-0 wrap-anywhere">
            {currencyIn(language, value).label}
          </span>
          <Icon of={ChevronDown} size={18} />
        </button>
      )}
    </div>
  );
}

const { InputBlur, InputChange, InputClick } = useCombobox.stateChangeTypes;

function CurrencySearch({
  value,
  on,
  onClose,
}: {
  value: string;
  on: On;
  onClose: (code: string, isLeft: boolean) => void;
}) {
  const { currency: t } = useT();
  const language = useLanguage();
  const all = useMemo(() => currencies(language), [language]);
  const [typed, setTyped] = useState('');
  const wanted = typed.trim().toLocaleLowerCase(language);
  const found = all.filter(({ name, code }) =>
    [name, code].some((text) => text.toLocaleLowerCase(language).includes(wanted)),
  );
  const used = all.findIndex(({ code }) => code === value);
  const { getInputProps, getMenuProps, getItemProps, highlightedIndex } = useCombobox({
    items: found,
    itemToString: (item) => item?.label ?? '',
    itemToKey: (item) => item?.code,
    isOpen: true,
    inputValue: typed,
    initialSelectedItem: all[used],
    initialHighlightedIndex: used,
    stateReducer(state, { type, changes }) {
      // Tab would choose the row that is marked, which the person may only have passed.
      if (type === InputBlur) return { ...changes, selectedItem: state.selectedItem };
      if (type === InputChange) return { ...changes, highlightedIndex: 0 };
      return type === InputClick ? state : changes;
    },
    onIsOpenChange: ({ type, selectedItem }) =>
      onClose(selectedItem?.code ?? value, type === InputBlur),
  });

  return (
    <div className="relative">
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-16 flex items-center text-muted">
          <Icon of={Search} size={18} />
        </span>
        <input
          {...getInputProps({
            'aria-label': t.find,
            onChange: ({ currentTarget }) => setTyped(currentTarget.value),
            // With nothing found there is no row to name.
            ...(found.length === 0 && { 'aria-activedescendant': '' }),
          })}
          className={`border border-edge pr-16 pl-[calc(28px+1.125rem)] ${INPUT} ${FILLS[on]}`}
        />
      </div>
      {/* From 768 it lies over what follows, or the card in the middle of the window would jump. */}
      <div className="fade-part mt-8 rounded-[15px] border border-hairline bg-floating p-4 shadow-floating wide:absolute wide:inset-x-0 wide:top-full wide:z-10">
        <ul
          {...getMenuProps({ 'aria-label': t.label })}
          className="max-h-[16.5rem] overflow-y-auto overscroll-contain rounded-[11px] [scrollbar-color:var(--color-muted)_transparent] [scrollbar-width:thin]"
        >
          {found.map((item, index) => {
            const isUsed = item.code === value;
            return (
              <li
                key={item.code}
                {...getItemProps({ item, index })}
                className={`flex min-h-[44px] cursor-default items-center gap-12 rounded-[11px] px-12 py-8 text-body ${isUsed ? 'font-strong' : ''} ${index === highlightedIndex ? 'bg-ink/8' : ''}`}
              >
                <span className="min-w-0 grow wrap-anywhere">{item.label}</span>
                <span className="font-data text-small text-muted">{item.code}</span>
                <span className="w-[1rem] shrink-0">{isUsed && <Icon of={Check} size={16} />}</span>
              </li>
            );
          })}
        </ul>
        <p role="status" className={found.length === 0 ? 'p-12 text-body text-muted' : ''}>
          {found.length === 0 && t.none}
        </p>
      </div>
    </div>
  );
}
