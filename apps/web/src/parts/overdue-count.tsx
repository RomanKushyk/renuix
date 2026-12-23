/** How many are overdue, in the app's one circle: none for zero, nor for what is not known. On a tab
 *  it stops growing with the tab's label [Navigation and Home]. */
export function OverdueCount({ count = 0, onTab = false }: { count?: number; onTab?: boolean }) {
  if (count === 0) return null;
  const isMany = count > 99;
  const side = isMany ? 28 : 20;
  const size = onTab ? `min(${side / 16}rem, ${side * 1.5}px)` : `${side / 16}rem`;
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-[50%] bg-overdue font-data leading-none font-strong text-on-accent ${onTab ? 'text-[min(0.75rem,18px)]' : 'text-label'}`}
      style={{ width: size, height: size }}
    >
      {isMany ? '99+' : count}
    </span>
  );
}
