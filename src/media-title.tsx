import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { mediaPath } from './entry-path';
import type { Entry } from './files';
import { colors } from './ui';

export function MediaTitle({ entry, wrapName, remotePath, inline }: {
  entry: Entry; wrapName?: boolean; remotePath?: string; inline?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const { height } = useWindowDimensions();
  const title = expanded ? mediaPath(entry, remotePath) : entry.name;
  // A very deep path must be readable without pushing the player offscreen.
  return <ScrollView key={entry.id} style={[!inline && styles.header, { maxHeight: height * 0.25 }]}
    nestedScrollEnabled bounces={false}>
    <Pressable testID="media-title" accessibilityRole="button" accessibilityLabel={title}
      accessibilityHint={expanded ? 'Show file name only' : 'Show full path'}
      accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}
      style={({ pressed }) => [styles.target, pressed && styles.pressed]}>
      <Text numberOfLines={expanded || wrapName ? undefined : 1} ellipsizeMode="middle"
        style={[styles.name, expanded && styles.path]}>{title}</Text>
    </Pressable>
  </ScrollView>;
}

const styles = StyleSheet.create({
  header: { flex: 1 },
  target: { minHeight: 44, justifyContent: 'center', paddingVertical: 6 },
  pressed: { opacity: 0.75 },
  name: { color: colors.text, fontSize: 17, fontWeight: '600' },
  path: { color: colors.lavender, fontSize: 15, fontWeight: '400' },
});
