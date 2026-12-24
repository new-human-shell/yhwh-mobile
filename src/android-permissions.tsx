import { Bell, ExternalLink, HardDrive, Image, MapPin, Music, Shield, Video } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, PermissionsAndroid, Platform, View } from 'react-native';
import storageAccess from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';
import { RowAction, styles } from './ui';

type Permission = Parameters<typeof PermissionsAndroid.check>[0];
const sdk = Number(Platform.Version);
const p = PermissionsAndroid.PERMISSIONS;
const selected = 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED' as Permission;
const groups: { label: string; icon: typeof Image; permissions: Permission[] }[] = [
  ...(sdk >= 33 ? [
    { label: 'Photos and videos', icon: Image, permissions: [p.READ_MEDIA_IMAGES, p.READ_MEDIA_VIDEO] },
    { label: 'Music and audio', icon: Music, permissions: [p.READ_MEDIA_AUDIO] },
    { label: 'Notifications', icon: Bell, permissions: [p.POST_NOTIFICATIONS] },
  ] : []),
  { label: 'Approximate location', icon: MapPin, permissions: [p.ACCESS_COARSE_LOCATION] },
];
const runtime = groups.flatMap(group => group.permissions);

async function grants() {
  const permissions = sdk >= 34 ? [...runtime, selected] : runtime;
  const allowed = await Promise.all(permissions.map(item => PermissionsAndroid.check(item)));
  return new Set<Permission>(permissions.filter((_, i) => allowed[i]));
}

export async function missingAndroidPermissions() {
  const allowed = await grants();
  return runtime.some(item => !allowed.has(item));
}

function failure(error: unknown) {
  Alert.alert('Android permissions', error instanceof Error ? error.message : String(error));
}

function appInfo() {
  void Linking.openSettings().catch(failure);
}

export function AndroidPermissions() {
  const [granted, setGranted] = useState<Set<Permission>>();
  const [home, setHome] = useState<boolean>();
  const [vlc, setVlc] = useState(false);
  const requesting = useRef(false);

  useEffect(() => {
    let revision = 0;
    async function refresh() {
      const current = ++revision;
      const [allowed, root, installed] = await Promise.all([
        grants(), storageAccess?.getHome?.(), storageAccess?.hasVlc?.(),
      ]);
      if (current !== revision) return;
      setGranted(allowed);
      setHome(!!root);
      setVlc(!!installed);
    }
    void refresh().catch(failure);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh().catch(failure);
    });
    return () => { revision++; subscription.remove(); };
  }, []);

  async function request(items: Permission[]) {
    if (requesting.current) return;
    requesting.current = true;
    try {
      const allowed = await grants();
      const missing: Permission[] = items.filter(item => !allowed.has(item));
      if (!missing.length) return appInfo();
      // Android 14+ requires the partial grant alongside the full visual permissions.
      if (sdk >= 34 && missing.some(item => item === p.READ_MEDIA_IMAGES || item === p.READ_MEDIA_VIDEO)) {
        missing.push(selected);
      }
      const result = await PermissionsAndroid.requestMultiple(missing);
      const updated = await grants();
      setGranted(updated);
      if (missing.some(item => item !== selected && !updated.has(item) &&
          result[item] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) {
        Alert.alert('Review YHWH permissions', 'Android requires you to change some permissions in App info.', [
          { text: 'Later', style: 'cancel' }, { text: 'App info', onPress: appInfo },
        ]);
      }
    } catch (error) {
      failure(error);
    } finally {
      requesting.current = false;
    }
  }

  function settings(target: 'yhwh' | 'vlc' | 'vlc-details') {
    if (!storageAccess?.openStorageSettings) return failure('Storage settings are unavailable in this build.');
    void storageAccess.openStorageSettings(target).catch(failure);
  }

  return <>
    <View style={styles.group}>
      <RowAction icon={HardDrive} label={sdk >= 30 ? 'YHWH · All files access' : 'YHWH · Storage'}
        detail={home == null ? 'Checking…' : home ? 'Allowed' : 'Open Android settings to allow access'}
        onPress={() => settings('yhwh')} />
      <RowAction icon={ExternalLink} label="YHWH · App info" onPress={appInfo} />
    </View>
    {vlc && <View style={styles.group}>
      {sdk >= 30 && <RowAction icon={Video} label="VLC · All files access"
        detail="Let VLC manage shared storage and remember playback progress." onPress={() => settings('vlc')} />}
      <RowAction icon={ExternalLink} label="VLC · App info"
        detail="Open Permissions to review VLC’s media access." onPress={() => settings('vlc-details')} />
    </View>}
    <View style={styles.group}>
      {granted && runtime.some(item => !granted.has(item)) && <RowAction icon={Shield}
        label="Request missing YHWH permissions" detail="Android asks separately for All files access."
        onPress={() => void request(runtime)} />}
      {groups.map(({ label, icon, permissions }) => {
        const detail = !granted ? 'Checking…' : permissions.every(item => granted.has(item)) ? 'Allowed'
          : permissions.some(item => granted.has(item)) ||
            (permissions.includes(p.READ_MEDIA_VIDEO) && granted.has(selected)) ? 'Limited' : 'Request access';
        return <RowAction key={label} icon={icon} label={label} detail={detail} onPress={() => void request(permissions)} />;
      })}
    </View>
  </>;
}
