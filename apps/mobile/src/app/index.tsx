import { formatItemPath } from '@renuix/core';
import { layout } from '@renuix/theme';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '@/i18n/use-t';
import { roles, useTextSize, useTextStyle, useTheme } from '@/theme/use-theme';

/** A specimen of the theme, until the first real screen (#20) takes its place. */
export default function Index() {
  const t = useT();
  const { colors } = useTheme();
  const sizeOf = useTextSize();
  const textStyle = useTextStyle();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + layout.margin, paddingBottom: insets.bottom + layout.margin },
      ]}
    >
      <Text role="heading" style={[textStyle('title'), { color: colors.ink }]}>
        {t.name}
      </Text>
      <Text style={[textStyle('small'), { color: colors.muted }]}>
        {formatItemPath(t.specimen.path)}
      </Text>
      {roles.map((role) => {
        const { size, line } = sizeOf(role);
        return (
          <View key={role} style={styles.row}>
            <Text style={[textStyle(role), styles.sample, { color: colors.ink }]}>
              {t.specimen.roles[role]}
            </Text>
            <Text style={[textStyle(role, 'data'), { color: colors.muted }]}>
              {`${size}/${line}`}
            </Text>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.margin, gap: layout.cardGap },
  row: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: layout.cardGap },
  sample: { flexGrow: 1 },
});
