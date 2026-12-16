import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export const longPressDelay = 400;

export function confirmLongPress() {
  const pulse = Platform.OS === 'android'
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press)
    : Haptics.selectionAsync();
  void pulse.catch(() => {}); // Haptics are optional and must never block selection.
}
