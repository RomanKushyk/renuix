/** What a menu and a select open: a floating part that hugs its rows. A window too low scrolls it. */
export const MENU =
  'fade-part z-20 overflow-y-auto overscroll-contain rounded-[15px] border border-hairline bg-floating p-4 text-ink shadow-floating [scrollbar-color:var(--color-muted)_transparent] [scrollbar-width:thin]';

/** The one in use is in 600, with `check` at the right. */
export const MENU_ROW =
  'flex min-h-[44px] cursor-default items-center justify-between gap-12 rounded-[11px] px-12 py-8 text-body font-medium wrap-anywhere outline-none data-highlighted:bg-ink/8 data-[state=checked]:font-strong';
