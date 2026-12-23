import { icon } from '@renuix/theme';
import type { LucideIcon } from 'lucide-react';

/** Drawn at its size in px, so the line stays 1.5, then scaled by CSS with the text beside it. One in
 *  the tab bar does not grow [Foundations]. */
export function Icon({
  of: Glyph,
  size,
  grows = true,
  className = '',
}: {
  of: LucideIcon;
  size: (typeof icon)[Exclude<keyof typeof icon, 'stroke'>];
  grows?: boolean;
  className?: string;
}) {
  const side = grows ? `${size / 16}rem` : size;
  return (
    <Glyph
      size={size}
      strokeWidth={icon.stroke}
      absoluteStrokeWidth
      aria-hidden
      className={`shrink-0 ${className}`}
      style={{ width: side, height: side }}
    />
  );
}
