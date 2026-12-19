import { icon } from '@renuix/theme';
import type { LucideIcon } from 'lucide-react';

/** Drawn at its size in px, so the line stays 1.5, then scaled by CSS with the text beside it. */
export function Icon({
  of: Glyph,
  size,
  className = '',
}: {
  of: LucideIcon;
  size: (typeof icon)[Exclude<keyof typeof icon, 'stroke'>];
  className?: string;
}) {
  const side = `${size / 16}rem`;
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
