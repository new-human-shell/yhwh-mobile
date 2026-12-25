import { Platform } from 'react-native';
import storageAccess from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';

export async function prepareMixedVideoAudio(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  if (!storageAccess?.prepareMixedVideoAudio) throw new Error('Audio mixing is unavailable in this build.');
  await storageAccess.prepareMixedVideoAudio();
}
