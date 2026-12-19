import { type FontFamilyDefinition, useFonts } from 'expo-font';
import { Platform } from 'react-native';

/** Manrope for prose, JetBrains Mono for data: figures, dates, part numbers [Foundations]. */
export const families = { prose: 'Manrope', data: 'JetBrains Mono' } as const;

// A phone build embeds the fonts (app.json), which neither the web nor Expo Go can. The condition
// is constant in a native release build, so the bundler drops the files there.
const faces: FontFamilyDefinition[] =
  __DEV__ || Platform.OS === 'web'
    ? [
        {
          fontFamily: families.prose,
          fontDefinitions: [
            {
              path: require('@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf'),
              weight: 400,
              style: 'normal',
            },
            {
              path: require('@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf'),
              weight: 500,
              style: 'normal',
            },
            {
              path: require('@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf'),
              weight: 600,
              style: 'normal',
            },
          ],
        },
        {
          fontFamily: families.data,
          fontDefinitions: [
            {
              path: require('@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf'),
              weight: 400,
              style: 'normal',
            },
            {
              path: require('@expo-google-fonts/jetbrains-mono/500Medium/JetBrainsMono_500Medium.ttf'),
              weight: 500,
              style: 'normal',
            },
            {
              path: require('@expo-google-fonts/jetbrains-mono/600SemiBold/JetBrainsMono_600SemiBold.ttf'),
              weight: 600,
              style: 'normal',
            },
          ],
        },
      ]
    : [];

/** True once text can be drawn. A font that fails to load leaves the system's, not a blank app. */
export function useFontsReady() {
  const [loaded, error] = useFonts(faces);
  return loaded || error !== null;
}
