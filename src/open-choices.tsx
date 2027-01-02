import { ExternalLink, File, Images, Play, Share2 } from 'lucide-react-native';
import { FlatList, Platform, Text, View } from 'react-native';
import type { Entry } from './files';
import { mediaPath } from './entry-path';
import { explainChoice, type OpenPlan } from './open-files';
import { RowAction, styles } from './ui';

export function OpenChoices({ plan, onVideo, onImages, onOne, onShare, systemOnly }: {
  plan: OpenPlan;
  onVideo: () => void;
  onImages: () => void;
  onOne: (entry: Entry) => void;
  onShare?: () => void;
  systemOnly: boolean;
}) {
  const { videos, images, files } = plan;
  const ios = Platform.OS === 'ios';
  return <FlatList data={files} keyExtractor={entry => entry.id} contentContainerStyle={styles.sheetScroll}
    ListHeaderComponent={<>
      <Text style={[styles.message, { paddingHorizontal: 6, paddingTop: 0 }]}>
        {systemOnly ? (ios ? 'iOS Open In' : 'Android’s standard viewer') +
          ' opens one file per request. Pick one below or choose an app that accepts multiple files through Share.'
          : explainChoice(plan, ios)}
      </Text>
      <View style={styles.group}>
        {!!videos.length && <RowAction icon={Play} label={videos.length === 1 ? 'Play video in YHWH' : 'Play ' + videos.length + ' videos in YHWH'} onPress={onVideo} />}
        {!!images.length && <RowAction icon={Images} label={images.length === 1 ? 'View image' : 'View ' + images.length + ' images'} onPress={onImages} />}
        {onShare && <RowAction icon={Share2} label={'Share ' + files.length + ' files with an app'}
          detail="Choose a receiving app. Some apps import the files instead of playing them." onPress={onShare} />}
      </View>
      <Text style={[styles.label, { margin: 6 }]}>{systemOnly ? 'Open one in a system app' : 'Open one file'}</Text>
    </>}
    renderItem={({ item }) => <RowAction icon={systemOnly ? ExternalLink : File} label={item.name}
      detail={item.mime + ' · ' + mediaPath(item)} onPress={() => onOne(item)} />} />;
}
