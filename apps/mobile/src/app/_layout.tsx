import { DarkTheme, DefaultTheme, SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { useFontsReady } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const ready = useFontsReady();
  const { scheme, colors } = useTheme();

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  // What shows behind the screens, such as while the keyboard moves.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.page);
  }, [colors.page]);

  if (!ready) return null;

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider
      value={{
        ...base,
        colors: {
          primary: colors.accent,
          background: colors.page,
          card: colors.card,
          text: colors.ink,
          border: colors.hairline,
          notification: colors.overdue,
        },
      }}
    >
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
