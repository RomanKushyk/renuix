import { colors, layout, text } from '@renuix/theme';
import { type TextStyle, useColorScheme, useWindowDimensions } from 'react-native';
import { families } from './fonts';

export type Role = keyof typeof text;
export const roles = Object.keys(text) as Role[];

/** The system's light or dark, and its colours. */
export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { scheme, colors: colors[scheme] };
}

/** A role's size and line height at the window's width. */
export function useTextSize() {
  const density = useWindowDimensions().width < layout.wideFrom ? 'narrow' : 'wide';
  return (role: Role) => text[role][density];
}

/** A role's text style, in the font for prose or for data. */
export function useTextStyle() {
  const sizeOf = useTextSize();
  return (role: Role, font: keyof typeof families = 'prose'): TextStyle => {
    const { weight, tracking = 0 }: { weight: 400 | 600; tracking?: number } = text[role];
    const { size, line } = sizeOf(role);
    return {
      fontFamily: families[font],
      fontSize: size,
      lineHeight: line,
      fontWeight: weight,
      letterSpacing: size * tracking,
    };
  };
}
