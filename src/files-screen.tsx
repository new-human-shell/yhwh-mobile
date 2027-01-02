import { requireOptionalNativeModule } from 'expo';
import { shareAsync } from 'expo-sharing';
import {
  Archive, ArrowDown, ArrowUp, ArrowUpDown, BookOpen, Bookmark, CheckSquare, ChevronLeft, ChevronRight, ChevronUp,
  Cloud as CloudIcon, Code2, Copy, EllipsisVertical, ExternalLink, Eye, EyeOff, FilePenLine, Folder, FolderInput, FolderOpen,
  FolderPlus, Grid2X2, HardDrive, House, Image as Picture, List, ListFilter, ListPlus, Play, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PanelBottom, Shield,
  Info, RefreshCw, Scissors, Search, Settings, Share2, Video, Square, Trash2, TriangleAlert, Type, X,
} from 'lucide-react-native';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AndroidPermissions, missingAndroidPermissions } from './android-permissions';
import { archiveEntries } from './archive';
import { dirtyEntries } from './cloud-jobs';
import { Clouds, useClouds } from './clouds';
import type { Cloud } from './cloud';
import { moveVisibleItem } from './bookmarks';
import { barItems, type Shortcut } from './bottom-bar';
import { actions, BottomBarEditor } from './bottom-bar-editor';
import { BinDrawer } from './bin-drawer';
import { FileList } from './browser';
import { FolderScroll } from './folder-scroll';
import { CommandEditor } from './command-editor';
import { checkPreview, planCommand, type FileCommand } from './file-commands';
import { matchesGlob, searchMatcher } from './glob';
import { CreatedDocumentEntrance, DocumentPane, type Document } from './document';
import { entryPath, lookupFolder, type ImageEnvironment } from './document-images';
import { searchEntries } from './file-search';
import { entryMatcher, resolveView, visible, type FileView, type FolderSource, type ViewSource } from './file-views';
import { filesOnly, orderedSelection, planOpen, type OpenPlan } from './open-files';
import { OpenChoices } from './open-choices';
import { ViewEditor } from './view-editor';
import { FileDrawer } from './file-drawer';
import { FileProperties } from './file-properties';
import { Gallery, type GalleryHandle } from './gallery';
import { VideoViewer } from './video-viewer';
import { PathBreadcrumbs } from './path-breadcrumbs';
import {
  appRoot, copyEntry, countFolderItems, createFolder, deleteEntry, deviceHome, entryRoot, isAppEntry, isSandboxLocation, isSessionFolder,
  isImage, isMarkdown, isRootEntry, isVideo, isWithin, listEntries, loadState, moveEntry, openDefaultApp, openDevicePath, openEntryIn, openSystemVideo,
  pickGrantedFolder, readForOpen, remapEntry, renameEntry, requestDeviceHome, resolveEntry, resolveFolderPath, saveState,
  setRootAccess, shareFiles, sortEntries, supportsDevicePaths, supportsRootAccess, uriForSharing, writeText,
  type Entry, type Sort,
} from './files';
import { quickCreate } from './quick-create';
import { namelessRed, RenameField } from './rename-field';
import { PasteBar, SelectionOverflow, SelectionToolbar } from './selection-toolbar';
import type { DecodedText } from './text-file';
import { colors, IconButton, RowAction, Sheet, styles } from './ui';
import { Welcome } from './welcome';
import storageAccess from '../modules/yhwh-storage-access/src/YhwhStorageAccessModule';

type Section = 'Browse' | 'Places' | 'Recent';
type Preferences = {
  sort: Sort; ascending: boolean; grid: boolean; hidden: boolean;
  thumbnails: boolean; folderThumbnails: boolean; wrapNames: boolean;
  inscriptions: boolean; fontSize: number; samuel: boolean;
  bottomBar?: Shortcut[];
  systemVideoViewer?: boolean;
  offeredPermissions?: boolean;
  textMode?: 'read' | 'source';
  markdownMode?: Document['mode'];
  imageEnvironment?: ImageEnvironment;
};
type SavedState = {
  preferences: Preferences; bookmarks: Entry[]; recent: Entry[]; pins: Entry[];
  clouds: Cloud[];
  commands: FileCommand[]; views: FileView[];
  home?: Entry; startup?: Entry; samuelStartup?: Entry;
};
type EditName = { entry: Entry; surface: 'title' | 'list' | 'drawer'; draft: string };
type NameChange = { entry: Entry; name: string };
type EntryChange = { before: Entry; after?: Entry };
type Transfer = 'copy' | 'move';
type Clipboard = { entries: Entry[]; transfer: Transfer };
type GalleryState = { images: Entry[]; initialId: string };
type FolderContents = { folder: Entry; revision: number; items?: Entry[]; error?: string };
type DirectoryDirection = 'back' | 'forward';
type DirectoryTrail = { folder?: Entry; anchor?: Entry; back: Entry[]; forward: Entry[] };
type DirectoryCommand = DirectoryDirection | 'parent' | 'open' | 'home' | 'location';
type DirectoryShortcutEvent = { command: DirectoryCommand; focusedEntryId?: string };
type Menu =
  | { type: 'browse' | 'new' | 'bottom-bar' | 'settings' | 'permissions' | 'sort' | 'startup' | 'path' | 'questions' | 'prefix' | 'image-paths' }
  | { type: 'clouds'; selected?: Cloud; picked?: Entry }
  | { type: 'views'; initial?: ViewSource }
  | { type: 'open-files'; plan: OpenPlan; systemOnly: boolean }
  | { type: 'command'; command?: FileCommand }
  | { type: 'ancestors'; entries: Entry[] }
  | { type: 'entry' | 'document' | 'photo'; entry: Entry }
  | { type: 'name' | 'properties'; entry: Entry }
  | { type: 'archive'; entries: Entry[]; destination: Entry }
  | { type: 'destination'; entries: Entry[]; transfer: Transfer; destination: Entry };

const initial: SavedState = {
  preferences: {
    sort: 'name', ascending: true, grid: false, hidden: false, thumbnails: true, folderThumbnails: true,
    wrapNames: true, inscriptions: true, fontSize: 16, samuel: false,
  },
  clouds: [],
  bookmarks: [], recent: [], pins: [], commands: [], views: [],
};
const noEntries: Entry[] = [];
const markdownModes = ['live', 'read', 'source'] as const;
const modeLabels = { live: 'Live Preview', read: 'Reading view', source: 'Source mode' };
const modeIcons = { live: Pencil, read: BookOpen, source: Code2 };
const imageVariables = ['IMAGE_PATH', 'IMAGE_PATH_IS_RECURSIVE', 'PREFIX', 'PREFIXES'] as const;
const directoryShortcuts = requireOptionalNativeModule<{
  addListener(event: 'onCommand', callback: (event: DirectoryShortcutEvent) => void): { remove(): void };
  setEnabledCommands(commands: string[]): void;
}>('YhwhDirectoryShortcuts');

const tabs: Section[] = ['Browse', 'Places', 'Recent'];

const sorts = [
  { key: 'name', label: 'Name' }, { key: 'newest', label: 'Modified' }, { key: 'largest', label: 'Size' },
] as const;

function addLocation(entries: Entry[], entry: Entry, limit?: number) {
  const updated = [entry, ...entries.filter(item => item.id !== entry.id)];
  return limit === undefined ? updated : updated.slice(0, limit);
}

function viewLocations(source: ViewSource) {
  return source.kind === 'list' ? source.entries : [source.folder];
}

function newFolderView(folder: Entry): FolderSource {
  return { kind: 'folder', folder, recursive: false, filter: 'all', mode: 'text', pattern: '' };
}

function inScope(entry: Entry, samuel: boolean, rootEnabled = false) {
  if (isRootEntry(entry)) return !samuel && rootEnabled;
  return samuel ? isAppEntry(entry) : !isSandboxLocation(entry);
}

async function startupHome(samuel: boolean, savedHome?: Entry) {
  if (samuel) return appRoot();
  const home = await deviceHome(savedHome);
  if (home || Platform.OS !== 'android') return home;
  const granted = await requestDeviceHome();
  if (!granted) {
    throw new Error(Number(Platform.Version) >= 30
      ? 'Allow All files access for YHWH to browse and manage files on this device.'
      : 'Allow storage access for YHWH to browse and manage files on this device.');
  }
  return granted;
}

function selectionRoots(entries: Entry[]) {
  return entries.filter(entry => !entries.some(other => other.id !== entry.id && isWithin(entry, other)));
}

export function FilesScreen() {
  const [local, setLocal] = useState<Entry>();
  const [device, setDevice] = useState<Entry>();
  const [initialized, setInitialized] = useState(false);
  const [atWelcome, setAtWelcome] = useState(true);
  const [editName, setEditName] = useState<EditName>();
  const activeName = useRef<EditName | undefined>(undefined);
  const documentSequence = useRef(0);
  const trailRef = useRef<DirectoryTrail>({ back: [], forward: [] });
  const [trail, setTrail] = useState(trailRef.current);
  const [folderScroll] = useState(() => new FolderScroll());
  const { folder } = trail;
  const [listing, setListing] = useState<FolderContents>();
  const [documents, setDocuments] = useState<Partial<Record<Section, Document>>>({});
  const [section, setSection] = useState<Section>('Browse');
  const [saved, setSaved] = useState(initial);
  const [menu, setMenu] = useState<Menu>();
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [pathError, setPathError] = useState('');
  const [systemImageEnvironment, setSystemImageEnvironment] = useState<ImageEnvironment>({});
  const [imageDraft, setImageDraft] = useState<ImageEnvironment>({});
  const [invalidPrefix, setInvalidPrefix] = useState<string>();
  const needsPrefixRepair = invalidPrefix !== undefined;
  const [rootEnabled, setRootEnabled] = useState(false);
  const [moveFolders, setMoveFolders] = useState<Entry[]>([]);
  const [moveError, setMoveError] = useState('');
  const [propertyCount, setPropertyCount] = useState<number>();
  const [clipboard, setClipboard] = useState<Clipboard>();
  const [selection, setSelection] = useState<Entry[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const viewer = useRef<GalleryHandle>(null);
  const [gallery, setGallery] = useState<GalleryState>();
  const [video, setVideo] = useState<{ entry: Entry; videos: Entry[] }>();
  const showingMedia = !!gallery || !!video;
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [regex, setRegex] = useState(false);
  const [recursive, setRecursive] = useState(true);
  const [activeView, setActiveView] = useState<{ source: ViewSource; name?: string }>();
  const selectOnLoad = useRef<ViewSource | undefined>(undefined);
  const [results, setResults] = useState<FolderContents & {
    searchKey: string; source?: ViewSource; pending?: boolean; limited?: boolean; warnings?: string[];
  }>();
  const [starting, setStarting] = useState(true);
  const [startupError, setStartupError] = useState('');
  const [revision, setRevision] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'~/bin' | 'Files'>('~/bin');
  const [busy, setBusy] = useState(false);
  const [boot, setBoot] = useState(0);
  const operation = useRef<Promise<void> | null>(null);
  const afterMenu = useRef<(() => void) | undefined>(undefined);
  const progress = useSharedValue(0);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(width - 55, 345);
  const tabDocument = documents[section];
  const document = tabDocument?.parked || (atWelcome && section === 'Browse') ? undefined : tabDocument;
  const prefs = saved.preferences;
  const home = prefs.samuel ? local : device;
  const savedStartup = prefs.samuel ? saved.samuelStartup : saved.startup;
  const startup = savedStartup && inScope(savedStartup, prefs.samuel) ? savedStartup : undefined;
  const actionFolder = atWelcome ? startup ?? home : folder;
  const directPaths = !prefs.samuel && supportsDevicePaths();
  const rootAccess = directPaths && supportsRootAccess();
  const canUseShellPath = directPaths && !!storageAccess?.evaluateShellPath;
  const markdownMode = prefs.markdownMode ?? 'live';
  const imageEnvironment = useMemo(() => ({ ...systemImageEnvironment, ...prefs.imageEnvironment }),
    [systemImageEnvironment, prefs.imageEnvironment]);
  const imageCwd = actionFolder ?? document?.entry.parent ?? home;
  const imageGrants = useMemo(() => Platform.OS === 'ios' && !prefs.samuel
    ? saved.bookmarks.filter(entry => entry.folder && inScope(entry, false))
    : noEntries, [prefs.samuel, saved.bookmarks]);
  const imageLocation = useMemo(() => ({
    cwd: imageCwd, home, grants: imageGrants, directPaths, elevated: rootEnabled,
  }), [imageCwd, home, imageGrants, directPaths, rootEnabled]);
  const term = query.trim();
  const filtered = !!term || !!activeView;
  const searchKey = JSON.stringify([term, regex, recursive, prefs.hidden]);
  const browsing = initialized && !atWelcome && section === 'Browse' && (!document || searching);
  const currentListing = listing?.folder === folder && listing?.revision === revision ? listing : undefined;
  const currentResults = results?.folder === folder && results?.revision === revision && results.searchKey === searchKey &&
    results.source === activeView?.source ? results : undefined;
  const contentsResult = filtered ? currentResults : currentListing;
  const loading = browsing && !!folder && !contentsResult;

  useEffect(() => {
    let active = true;
    void storageAccess?.imageEnvironment?.().then(environment => {
      if (active) setSystemImageEnvironment(environment);
    }).catch(error => console.warn('Could not read image paths', error));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const prefix = imageEnvironment.PREFIX;
    setInvalidPrefix(undefined);
    if (prefix === '') setInvalidPrefix(prefix);
    else if (prefix) void lookupFolder(prefix, imageLocation).then(found => {
      if (active) setInvalidPrefix(found ? undefined : prefix);
    });
    return () => { active = false; };
  }, [imageEnvironment.PREFIX, imageLocation, revision]);

  useEffect(() => {
    let alive = true;
    setStartupError('');
    setInitialized(false);
    setStarting(true);
    async function start() {
      const state = await loadState(initial);
      if (!alive) return;
      const persisted = { ...initial, ...state, preferences: { ...initial.preferences, ...state.preferences } };
      const samuel = persisted.preferences.samuel;
      const startAt = samuel ? persisted.samuelStartup : persisted.startup;
      const root = await startupHome(samuel, persisted.home);
      const custom = startAt && inScope(startAt, samuel)
        ? await resolveEntry(startAt).catch(() => undefined)
        : undefined;
      if (!alive) return;
      setSaved(persisted);
      if (samuel) setLocal(root ?? undefined);
      else setDevice(root ?? undefined);
      const folder = custom ?? root ?? undefined;
      putTrail({ folder, anchor: folder, back: [], forward: [] });
      setAtWelcome(!custom);
      setInitialized(true);
      setStarting(false);
    }
    start().catch(error => {
      if (alive) {
        setStartupError(error instanceof Error ? error.message : String(error));
        setStarting(false);
      }
    });
    return () => { alive = false; };
  }, [boot]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !initialized || prefs.samuel || prefs.offeredPermissions) return;
    let active = true;
    void missingAndroidPermissions().then(missing => {
      if (!active) return;
      setSaved(state => ({ ...state, preferences: { ...state.preferences, offeredPermissions: true } }));
      if (missing) Alert.alert('Review permissions?', 'You can allow photos, videos and audio for browsing, notifications for sign-in, and approximate location for tools. VLC has its own access switch.', [
        { text: 'Later', style: 'cancel' },
        { text: 'Review', onPress: () => setMenu({ type: 'permissions' }) },
      ]);
    }).catch(report);
    return () => { active = false; };
  }, [initialized, prefs.samuel, prefs.offeredPermissions]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !initialized || prefs.samuel) return;
    let active = true;
    let previouslyAllowed = true;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      void deviceHome().then(current => {
        if (!active || !!current === previouslyAllowed) return;
        previouslyAllowed = !!current;
        if (current) {
          setDevice(current);
          setRevision(value => value + 1);
        } else {
          Alert.alert('Storage access is off', 'YHWH needs storage access to browse and edit shared files.', [
            { text: 'Later', style: 'cancel' },
            { text: 'Allow access', onPress: () => void requestDeviceHome().catch(report) },
          ]);
        }
      }).catch(report);
    });
    return () => { active = false; subscription.remove(); };
  }, [initialized, prefs.samuel]);

  useEffect(() => {
    if (!initialized) return;
    void saveState({
      preferences: saved.preferences, clouds: saved.clouds,
      home: saved.home,
      startup: saved.startup,
      samuelStartup: saved.samuelStartup,
      views: saved.views.filter(view => !viewLocations(view.source).some(isSessionFolder)),
      commands: saved.commands.filter(cmd => !isSessionFolder(cmd.source) && !isSessionFolder(cmd.destination)),
      bookmarks: saved.bookmarks.filter(entry => !isSessionFolder(entry)),
      recent: saved.recent.filter(entry => !isSessionFolder(entry)),
      pins: saved.pins.filter(entry => !isSessionFolder(entry)),
    }).catch(error => console.warn('Could not save file preferences', error));
  }, [initialized, saved]);

  useEffect(() => {
    if (!browsing || !folder || filtered || currentListing) return;
    let active = true;
    listEntries(folder).then(items => {
      if (active) setListing({ folder, revision, items });
    }, error => {
      if (active) setListing({ folder, revision, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { active = false; };
  }, [browsing, folder, revision, filtered, currentListing]);

  useEffect(() => {
    if (!browsing || !folder || !filtered) {
      setResults(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    if (activeView) {
      const { source } = activeView;
      const context = { folder, revision, searchKey, source };
      const allowed = (entry: Entry) => inScope(entry, prefs.samuel, rootEnabled);
      if (!viewLocations(source).every(allowed)) {
        setResults({ ...context, error: 'This view needs access to a different storage location.' });
        return;
      }
      void resolveView(source, {
        resolve: resolveEntry, list: listEntries, showHidden: prefs.hidden, isVideo, isImage, signal,
      }).then(({ entries, warnings }) => {
        if (signal.aborted) return;
        const items = entries.filter(allowed);
        setResults({ ...context, items, warnings });
        if (selectOnLoad.current === source) {
          selectOnLoad.current = undefined;
          setSelection(items);
        }
      }, error => {
        if (!signal.aborted) setResults({ ...context, error: error instanceof Error ? error.message : String(error) });
      });
      return () => controller.abort();
    }
    const debounce = setTimeout(async () => {
      const context = { folder, revision, searchKey };
      try {
        const result = await searchEntries(folder, searchMatcher(term, regex), listEntries, {
          recursive, showHidden: prefs.hidden, signal,
          onProgress: items => {
            if (!signal.aborted) setResults({ ...context, items, pending: true });
          },
        });
        if (!signal.aborted) setResults({ ...context, ...result });
      } catch (error) {
        if (!signal.aborted) setResults({ ...context, error: error instanceof Error ? error.message : String(error) });
      }
    }, 160);
    return () => { clearTimeout(debounce); controller.abort(); };
  }, [browsing, folder, term, revision, recursive, regex, prefs.hidden, searchKey, filtered, activeView, prefs.samuel, rootEnabled]);

  const destination = menu?.type === 'destination' ? menu.destination : undefined;
  useEffect(() => {
    if (!destination) return;
    let active = true;
    setMoveFolders([]);
    setMoveError('');
    listEntries(destination).then(items => {
      if (active) setMoveFolders(items.filter(entry => entry.folder));
    }, error => { if (active) setMoveError(String(error)); });
    return () => { active = false; };
  }, [destination]);

  const properties = menu?.type === 'properties' ? menu.entry : undefined;
  useEffect(() => {
    setPropertyCount(undefined);
    if (!properties?.folder) return;
    let active = true;
    countFolderItems(properties, prefs.hidden).then(count => { if (active) setPropertyCount(count); }, () => {});
    return () => { active = false; };
  }, [properties, prefs.hidden, revision]);

  useEffect(() => {
    progress.set(withTiming(drawer ? 1 : 0, {
      duration: 245, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System,
    }));
  }, [drawer, progress]);
  const contentStyle = useAnimatedStyle(() => ({ transform: [{ translateX: progress.get() * drawerWidth }] }));
  const drawerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (progress.get() - 1) * drawerWidth }] }));

  const refresh = useCallback(() => setRevision(value => value + 1), []);

  const jobs = useClouds(saved.clouds, initialized && !prefs.samuel, refresh,
    dirtyEntries(Object.values(documents)));

  function setPreference(update: Partial<Preferences>) {
    setSaved(state => ({ ...state, preferences: { ...state.preferences, ...update } }));
  }

  function leaveSearch() {
    setActiveView(undefined);
    selectOnLoad.current = undefined;
    setSearching(false);
    setQuery('');
    setRegex(false);
    setRecursive(true);
    Keyboard.dismiss();
  }

  function closeMenuThen(action: () => void) {
    setMenu(undefined);
    if (Platform.OS === 'ios' && menu) afterMenu.current = action;
    else action();
  }

  function finishMenuDismissal() {
    const pending = afterMenu.current;
    afterMenu.current = undefined;
    pending?.();
  }

  function clearSelection() {
    setMoreOpen(false);
    setSelection([]);
  }

  function selectEntry(entry: Entry) {
    if (!entry.parent) {
      rowMenu(entry);
      return;
    }
    Keyboard.dismiss();
    finishInlineName();
    setSelection(current => current.some(item => item.id === entry.id)
      ? current.filter(item => item.id !== entry.id)
      : [...current, entry]);
  }

  function putTrail(next: DirectoryTrail) {
    trailRef.current = next;
    setTrail(next);
  }

  function showFolder(keepDrawer = false) {
    clearSelection();
    finishInlineName();
    setAtWelcome(false);
    setSection('Browse');
    if (!keepDrawer) setDrawer(false);
    setDocuments(before => {
      const current = before.Browse;
      if (current && (current.pinned || current.draft !== current.original)) {
        return { ...before, Browse: { ...current, parked: true } };
      }
      return { ...before, Browse: undefined };
    });
    leaveSearch();
  }

  function goTo(target: Entry, keepDrawer = false) {
    const previous = trailRef.current;
    if (target.id !== previous.folder?.id) {
      putTrail({
        folder: target,
        anchor: previous.anchor ?? target,
        back: previous.folder ? [...previous.back, previous.folder] : [],
        forward: [],
      });
    } else if (target !== previous.folder) putTrail({ ...previous, folder: target });
    showFolder(keepDrawer);
  }

  function stepDirectory(direction: DirectoryDirection) {
    void run(async () => {
      const current = trailRef.current;
      const opposite = direction === 'back' ? 'forward' : 'back';
      const pending = current[direction].slice();
      while (pending.length) {
        const entry = pending.pop()!;
        if (!inScope(entry, prefs.samuel, rootEnabled)) continue;
        let target: Entry;
        try {
          target = await resolveEntry(entry);
        } catch (error) {
          if (!/ENOENT|ENOTDIR|no such file|no longer available/i.test(String(error))) throw error;
          continue;
        }
        if (!target.folder || target.id === current.folder?.id) continue;
        if (trailRef.current !== current) return;
        putTrail({
          ...current,
          folder: target,
          [direction]: pending,
          [opposite]: current.folder ? [...current[opposite], current.folder] : current[opposite],
        });
        showFolder();
        return;
      }
      if (trailRef.current === current) putTrail({ ...current, [direction]: [] });
    });
  }

  function goWelcome() {
    clearSelection();
    finishInlineName();
    setAtWelcome(true);
    setSection('Browse');
    setDrawer(false);
    leaveSearch();
  }

  async function getHome(): Promise<Entry | undefined> {
    if (prefs.samuel) return local;
    const target = await deviceHome(saved.home).catch(() => null) ?? await requestDeviceHome();
    if (!target) return undefined;
    setDevice(target);
    setSaved(state => ({ ...state, home: target }));
    return target;
  }

  async function resolveActionFolder() {
    if (atWelcome && startup) {
      const target = await resolveEntry(startup);
      if (!target.folder) throw new Error('Choose a new startup folder in Settings.');
      return target;
    }
    return actionFolder ?? getHome();
  }

  function openHome() {
    void run(async () => {
      const target = await getHome();
      if (target) goTo(target);
    });
  }

  function openParent() {
    const parent = trailRef.current.folder?.parent;
    if (parent && !operation.current) goTo(parent);
  }

  function openAnchor() {
    void run(async () => {
      const anchor = trailRef.current.anchor;
      if (anchor) goTo(await resolveEntry(anchor));
    });
  }

  function setAnchor() {
    void run(async () => {
      const anchor = await resolveActionFolder();
      if (anchor) putTrail({ ...trailRef.current, anchor });
    });
  }

  function openCollection(section: 'Places' | 'Recent') {
    clearSelection();
    finishInlineName();
    setDrawer(false);
    leaveSearch();
    setSection(section);
    setDocuments(before => {
      const current = before[section];
      return current ? { ...before, [section]: { ...current, parked: true } } : before;
    });
  }

  function setStartup(entry?: Entry) {
    if (entry && isRootEntry(entry)) return;
    setSaved(state => prefs.samuel ? { ...state, samuelStartup: entry } : { ...state, startup: entry });
    setMenu(undefined);
  }

  function toggleSamuel() {
    const rename = takeName();
    closeMenuThen(() => void run(async () => {
      const renamed = await commitName(rename);
      const samuel = !prefs.samuel;
      const root = await startupHome(samuel, saved.home);
      const preferred = samuel ? saved.samuelStartup : saved.startup;
      const target = preferred && inScope(preferred, samuel)
        ? await resolveEntry(preferred).catch(() => undefined)
        : undefined;
      for (const label of tabs) {
        const doc = documents[label];
        if (doc && doc.draft !== doc.original) {
          await writeDocument(label, doc, doc.entry.id === rename?.entry.id && renamed ? renamed : doc.entry);
        }
      }
      if (samuel && supportsRootAccess()) {
        await setRootAccess(false);
        setRootEnabled(false);
      }
      setDocuments({});
      setClipboard(undefined);
      setPreference({ samuel });
      if (samuel) setLocal(root ?? undefined);
      else setDevice(root ?? undefined);
      const folder = target ?? root ?? undefined;
      putTrail({ folder, anchor: folder, back: [], forward: [] });
      if (target) showFolder();
      else goWelcome();
    }, true));
  }

  function report(error: unknown) {
    Alert.alert('YHWH Files', error instanceof Error ? error.message : String(error));
  }

  function run(work: () => Promise<void>, queued = false): Promise<void> {
    const active = operation.current;
    if (active) return queued ? active.then(() => run(work, true)) : Promise.resolve();
    setBusy(true);
    const task = Promise.resolve().then(work).catch(report).finally(() => {
      operation.current = null;
      setBusy(false);
    });
    operation.current = task;
    return task;
  }

  function toggleRootAccess() {
    if (!rootAccess || operation.current) return;
    function changeAccess() {
      void run(async () => {
        if (rootEnabled && activeName.current && isRootEntry(activeName.current.entry)) {
          await commitName(takeName());
        }
        await setRootAccess(!rootEnabled);
        setRootEnabled(!rootEnabled);
        setPathError('');
        if (!rootEnabled) return;
        setDocuments(current => Object.fromEntries(Object.entries(current).filter(([, doc]) => !doc || !isRootEntry(doc.entry))));
        setGallery(current => current?.images.some(isRootEntry) ? undefined : current);
        setVideo(current => current?.videos.some(isRootEntry) ? undefined : current);
        setClipboard(current => {
          const entries = current?.entries.filter(entry => !isRootEntry(entry));
          return current && entries?.length ? { ...current, entries } : undefined;
        });
        const current = trailRef.current;
        const wasElevated = !!current.folder && isRootEntry(current.folder);
        putTrail({
          folder: wasElevated ? home : current.folder,
          anchor: current.anchor && isRootEntry(current.anchor) ? home : current.anchor,
          back: current.back.filter(entry => !isRootEntry(entry)),
          forward: current.forward.filter(entry => !isRootEntry(entry)),
        });
        if (wasElevated) goWelcome();
      });
    }
    const dirty = rootEnabled && Object.values(documents).some(doc => doc && isRootEntry(doc.entry) && doc.draft !== doc.original);
    if (dirty) Alert.alert('Turn off root access?', 'This will discard unsaved edits to root files.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Turn off', onPress: changeAccess },
    ]);
    else changeAccess();
  }

  function promptPath() {
    setPath('');
    setPathError('');
    setMenu({ type: 'path' });
  }

  async function evaluatePath(value: string) {
    return storageAccess?.evaluateShellPath?.(value, entryPath(imageCwd) ?? null,
      entryPath(home) ?? null, { IMAGE_PATH_IS_RECURSIVE: '1', ...imageEnvironment }) ?? value;
  }

  function openPath(input: string, fromForm = false, shell = false) {
    if (!input || operation.current) return;
    void run(async () => {
      setPathError('');
      try {
        const value = shell ? await evaluatePath(input) : input;
        const fromHome = value === '~' || value.startsWith('~/');
        const base = fromHome ? await getHome() : trailRef.current.folder ?? home;
        const entry = directPaths && value.startsWith('/') ? await openDevicePath(value, rootEnabled)
          : base ? await resolveFolderPath(base, fromHome ? value.slice(2) : value) : undefined;
        if (!entry) throw new Error('Open a location first.');
        await openResolvedEntry(entry);
        setMenu(undefined);
        Keyboard.dismiss();
      } catch (error) {
        if (!fromForm) throw error;
        setPathError(error instanceof Error ? error.message : String(error));
      }
    });
  }

  function setPrefix(input: string, shell = false, suggested = false) {
    if (!input || operation.current) return;
    void run(async () => {
      setPathError('');
      try {
        const prefix = shell ? await evaluatePath(input) : input;
        let target = await lookupFolder(prefix, imageLocation);
        if (!target) {
          if (suggested && home) target = await createFolder(home, '.global');
          else throw new Error('Choose an accessible directory.');
        }
        const value = prefix === '~' || prefix.startsWith('~/') ? entryPath(target) ?? prefix : prefix;
        setPreference({ imageEnvironment: { ...prefs.imageEnvironment, PREFIX: value } });
        setMenu(undefined);
        Keyboard.dismiss();
      } catch (error) {
        setPathError(error instanceof Error ? error.message : String(error));
      }
    });
  }

  function confirmDiscard(found: Document, then: () => void) {
    if (found.draft === found.original) { then(); return; }
    Alert.alert('Discard unsaved changes?', found.entry.name, [
      { text: 'Keep editing', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: then },
    ]);
  }

  function rememberOpened(entry: Entry) {
    setSaved(previous => ({ ...previous, recent: addLocation(previous.recent, entry, 30) }));
  }

  function clearHistory() {
    const ids = new Set(recent.map(entry => entry.id));
    Alert.alert('Clear history?', 'Remove these entries from History? Your files and bookmarks will stay where they are.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear history', onPress: () => setSaved(state => ({
        ...state, recent: state.recent.filter(entry => !ids.has(entry.id)),
      })) },
    ]);
  }

  function loadDocument(entry: Entry, mode: Document['mode'], text: DecodedText, tab = section) {
    clearSelection();
    const { content: original, encoding } = text;
    const instance = ++documentSequence.current;
    setDocuments(previous => ({ ...previous, [tab]: { entry, original, draft: original, encoding, mode, instance } }));
    rememberOpened(entry);
    if (tab === 'Browse') setAtWelcome(false);
    leaveSearch();
    setDrawer(false);
  }

  async function mediaSiblings(entry: Entry, matches: (item: Entry) => boolean) {
    // A normal tap uses the real parent, even from search, history or the drawer.
    const siblings = entry.parent ? await listEntries(entry.parent) : [];
    return sortEntries([entry, ...siblings.filter(item =>
      item.id !== entry.id && matches(item) && visible(item, prefs.hidden))], prefs.sort, prefs.ascending, pinIds);
  }

  async function showGallery(entry: Entry, exact?: Entry[]) {
    const images = exact ?? await mediaSiblings(entry, isImage);
    if (!exact) leaveSearch();
    setDrawer(false);
    setGallery({ images, initialId: entry.id });
    rememberOpened(entry);
  }

  function imageSaved(entry: Entry) {
    const replace = (items: Entry[]) => items.map(item => item.id === entry.id ? entry : item);
    // Preserve swipe order even if the folder is sorted by modification time.
    setGallery(current => current && { ...current, images: replace(current.images) });
    setSaved(state => ({ ...state, recent: replace(state.recent), bookmarks: replace(state.bookmarks), pins: replace(state.pins) }));
    refresh();
    jobs.saved(entry);
  }

  async function showVideo(entry: Entry, exact?: Entry[]) {
    const videos = exact ?? await mediaSiblings(entry, isVideo).catch(error => {
      Alert.alert('Playing only ' + entry.name, 'Could not list the other videos. ' +
        (error instanceof Error ? error.message : String(error)));
      return [entry];
    });
    setDrawer(false);
    if (!exact) leaveSearch();
    setVideo({ entry, videos });
    rememberOpened(entry);
  }

  async function openResolvedEntry(entry: Entry, exact?: Entry[]) {
    if (entry.folder) {
      goTo(entry);
    } else if (isImage(entry)) {
      await showGallery(entry, exact);
    } else if (isVideo(entry)) {
      if (prefs.systemVideoViewer) {
        await openSystemVideo(entry);
        rememberOpened(entry);
      } else await showVideo(entry, exact);
    } else if (tabDocument?.entry.id === entry.id) {
      clearSelection();
      if (section === 'Browse') setAtWelcome(false);
      updateDocument({ parked: false });
      setDrawer(false);
      leaveSearch();
    } else {
      const target = await readForOpen(entry);
      if (!('text' in target)) {
        await openDefaultApp(entry, target.mime);
        rememberOpened(entry);
        return;
      }
      const mode = isMarkdown(entry) ? markdownMode : prefs.textMode ?? 'source';
      const load = () => loadDocument(entry, mode, target.text);
      if (tabDocument) confirmDiscard(tabDocument, load);
      else load();
    }
  }

  function openEntry(input: Entry, listed = false) {
    if (!inScope(input, prefs.samuel, rootEnabled)) return;
    void run(async () => openResolvedEntry(listed ? input : await resolveEntry(input)));
  }

  function openListed(entry: Entry) {
    if (activeView && (isImage(entry) || isVideo(entry))) {
      const exact = contents.filter(isImage(entry) ? isImage : isVideo);
      void run(() => openResolvedEntry(entry, exact));
    } else openEntry(entry, section === 'Browse');
  }

  function openFiles(items: Entry[], systemOnly = false) {
    const plan = planOpen(items, { isImage, isVideo }, prefs.systemVideoViewer);
    if (plan.kind === 'empty') {
      Alert.alert('No files to open', 'This selection contains no regular files. Use a folder view to include files in subfolders.');
      return;
    }
    if (!plan.files.every(item => inScope(item, prefs.samuel, rootEnabled))) {
      Alert.alert('Storage access changed', 'Reopen the folder and select the files again.');
      return;
    }
    setMoreOpen(false);
    Keyboard.dismiss();
    if (plan.kind === 'choose' || (systemOnly && plan.files.length > 1)) {
      setMenu({ type: 'open-files', plan, systemOnly });
      return;
    }
    if (systemOnly) { openIn(plan.files[0]); return; }
    closeMenuThen(() => void run(async () => {
      const [first] = plan.files;
      if (plan.kind === 'images') await showGallery(first, plan.files);
      else if (plan.kind === 'videos') await showVideo(first, plan.files);
      else await openResolvedEntry(await resolveEntry(first));
    }));
  }

  function withSelection(action: (items: Entry[]) => void) {
    try { action(orderedSelection(contents, selectionIds)); }
    catch (error) { report(error); }
  }

  function openSelected() {
    if (selection.length === 1 && selection[0].folder) openEntry(selection[0]);
    else withSelection(openFiles);
  }

  function saveList(items: Entry[]) {
    setMoreOpen(false);
    const entries = filesOnly(items);
    if (!entries.length) { Alert.alert('No files to save', 'Choose files or create a folder view.'); return; }
    setMenu({ type: 'views', initial: { kind: 'list', entries } });
  }

  function saveView(view: FileView) {
    if (viewLocations(view.source).some(isSessionFolder)) {
      Alert.alert('Temporary folder access', 'Choose a folder with access that lasts after you close YHWH.');
      return;
    }
    setSaved(state => ({ ...state, views: state.views.some(item => item.id === view.id)
      ? state.views.map(item => item.id === view.id ? view : item) : [...state.views, view] }));
    if (activeView && (activeView.source === view.source ||
        activeView.source === saved.views.find(item => item.id === view.id)?.source)) {
      clearSelection();
      setActiveView(view);
    }
    setMenu(undefined);
  }

  function previewView(source: ViewSource, name?: string, select = false) {
    const target = source.kind === 'folder' ? source.folder : folder ?? source.entries[0]?.parent;
    if (!target) { Alert.alert('Open a folder first'); return; }
    goTo(target);
    setSearching(true);
    selectOnLoad.current = select ? source : undefined;
    setActiveView({ source, name });
    setMenu(undefined);
  }

  function selectMatches(source: FolderSource) {
    if (source.recursive) { previewView(source, undefined, true); return; }
    // In one folder keep nonmatches visible so the selection is easy to refine by hand.
    void run(async () => {
      const matches = entryMatcher(source, { isVideo, isImage });
      const target = await resolveEntry(source.folder);
      if (!inScope(target, prefs.samuel, rootEnabled)) throw new Error('This folder is outside the current storage location.');
      const items = await listEntries(target);
      const selected = items.filter(entry => visible(entry, prefs.hidden) && matches(entry));
      if (!selected.length) { Alert.alert('No matching files', 'Try another name or include subfolders.'); return; }
      goTo(target);
      setListing({ folder: target, revision, items });
      setSelection(selected);
      setMenu(undefined);
    });
  }

  function closeDocument() {
    if (!document) return;
    finishInlineName();
    confirmDiscard(document, () => setDocuments(previous => ({ ...previous, [section]: undefined })));
  }

  function updateDocument(update: Partial<Document>) {
    setDocuments(previous => {
      const current = previous[section];
      return current ? { ...previous, [section]: { ...current, ...update } } : previous;
    });
  }

  function goBack() {
    if (menu) { setMenu(undefined); return true; }
    if (moreOpen) { setMoreOpen(false); return true; }
    if (video) { setVideo(undefined); return true; }
    if (gallery) { viewer.current?.close(); return true; }
    if (selection.length) { clearSelection(); return true; }
    if (drawer) { closeDrawer(); return true; }
    if (searching) { leaveSearch(); return true; }
    if (document) { closeDocument(); return true; }
    if (section !== 'Browse') { setSection('Browse'); return true; }
    if (atWelcome) return false;
    if (trail.back.length) { stepDirectory('back'); return true; }
    if (folder?.parent) { goTo(folder.parent); return true; }
    goWelcome();
    return true;
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  });

  function promptRename(entry: Entry) {
    setName(entry.name);
    setMenu({ type: 'name', entry });
  }

  function toggleBookmark(entry: Entry) {
    if (section === 'Places') clearSelection();
    setSaved(state => ({
      ...state, bookmarks: state.bookmarks.some(item => item.id === entry.id) ?
        state.bookmarks.filter(item => item.id !== entry.id) : addLocation(state.bookmarks, entry),
    }));
    setMenu(undefined);
  }

  function reorderPlaces(from: number, to: number) {
    setSaved(state => {
      const bookmarks = moveVisibleItem(state.bookmarks, places, from, to);
      return bookmarks === state.bookmarks ? state : { ...state, bookmarks };
    });
  }

  function attachFolder() {
    if (prefs.samuel) return;
    closeMenuThen(() => void run(async () => {
      const picked = await requestDeviceHome();
      if (!picked) return;
      setSaved(state => ({ ...state, bookmarks: addLocation(state.bookmarks, picked) }));
      goTo(picked);
    }));
  }

  async function remapEntries(changes: EntryChange[]) {
    if (changes.length === 0) return;
    const currentTrail = trailRef.current;
    const link = async (item?: Entry) => {
      if (!item) return undefined;
      const change = changes.find(({ before }) => isWithin(item, before));
      if (!change) return item;
      return change.after ? remapEntry(item, change.before, change.after).catch(() => undefined) : undefined;
    };
    const links = async (items: Entry[]) => (await Promise.all(items.map(link)))
      .filter((item): item is Entry => item !== undefined);
    const [bookmarks, recent, pins, current, anchor, back, forward, copied, startup, samuelStartup, ...updatedDocs] = await Promise.all([
      links(saved.bookmarks), links(saved.recent), links(saved.pins), link(currentTrail.folder), link(currentTrail.anchor),
      links(currentTrail.back), links(currentTrail.forward), links(clipboard?.entries ?? []),
      link(saved.startup), link(saved.samuelStartup),
      ...tabs.map(async label => {
        const doc = documents[label];
        return doc ? { instance: doc.instance, entry: await link(doc.entry) } : undefined;
      }),
    ]);
    const commands = !changes.some(change => change.before.folder) ? saved.commands : await Promise.all(saved.commands.map(async command => {
      const [source, destination] = await Promise.all([link(command.source), link(command.destination)]);
      // Keep commands editable when a folder is removed.
      return { ...command, source: source ?? command.source, destination: destination ?? command.destination };
    }));
    // Preserve a saved rule if its folder goes away, so it can be redirected.
    const views = await Promise.all(saved.views.map(async view => {
      const { source } = view;
      if (source.kind === 'folder') return { ...view, source: { ...source, folder: await link(source.folder) ?? source.folder } };
      // Keep the last unavailable reference if a list would become empty. It
      // retains the original storage scope and can be repaired or deleted.
      const entries = await links(source.entries);
      return entries.length ? { ...view, source: { ...source, entries } } : view;
    }));
    setSaved(state => ({ ...state, bookmarks, recent, pins, startup, samuelStartup, commands, views }));
    const index = saved.views.findIndex(view => view.source === activeView?.source);
    if (index !== -1) setActiveView(current => current?.source === saved.views[index].source ? views[index] : current);
    if (trailRef.current === currentTrail) {
      const folder = current ?? currentTrail.folder?.parent ?? home;
      putTrail({ folder, anchor: anchor ?? folder, back, forward });
    }
    if (clipboard) setClipboard(copied.length ? { ...clipboard, entries: copied } : undefined);
    setDocuments(latest => {
      const next = { ...latest };
      tabs.forEach((label, index) => {
        const current = latest[label];
        const remapped = updatedDocs[index];
        if (current && remapped && current.instance === remapped.instance) {
          const { entry } = remapped;
          if (!entry) { next[label] = undefined; return; }
          // A filename change can opt into or out of Markdown without reloading the draft.
          const markdown = isMarkdown(entry);
          const mode = markdown === isMarkdown(current.entry) ? current.mode : markdown ? markdownMode : 'source';
          next[label] = { ...current, entry, mode };
        }
      });
      return next;
    });
  }

  async function remap(before: Entry, after?: Entry) {
    await remapEntries([{ before, after }]);
  }

  function remove(items: Entry[]) {
    if (section === 'Places') return;
    setMoreOpen(false);
    const targets = selectionRoots(items).filter(item => item.parent);
    if (!targets.length) return;
    const title = targets.length === 1 ? 'Delete ' + targets[0].name + '?' : 'Delete ' + targets.length + ' items?';
    closeMenuThen(() => Alert.alert(title, targets.some(item => item.folder) ? 'This also deletes folder contents.' : undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void run(async () => {
        const changes: EntryChange[] = [];
        try {
          for (const before of targets) {
            await deleteEntry(await resolveEntry(before));
            changes.push({ before });
          }
        } finally {
          await remapEntries(changes);
          setSelection(current => current.filter(item => !changes.some(({ before }) => isWithin(item, before))));
          refresh();
        }
      }) },
    ]));
  }

  function submitName() {
    if (menu?.type !== 'name' || !name.trim()) return;
    const { entry } = menu;
    const value = name.trim();
    void run(async () => {
      await remap(entry, await renameEntry(entry, value));
      setMenu(undefined);
      refresh();
    });
  }

  function beginName(entry: Entry, surface: EditName['surface']) {
    const edit = { entry, surface, draft: entry.name };
    activeName.current = edit;
    setEditName(edit);
  }

  function takeName(edit = activeName.current, value = edit?.draft): NameChange | undefined {
    if (!edit || edit !== activeName.current) return;
    activeName.current = undefined;
    setEditName(undefined);
    const { entry } = edit;
    const name = value?.trim();
    if (name && name !== entry.name) return { entry, name };
  }

  async function commitName(change?: NameChange) {
    if (!change) return undefined;
    const next = await renameEntry(change.entry, change.name);
    await remap(change.entry, next);
    refresh();
    return next;
  }

  function finishInlineName(edit?: EditName, value?: string) {
    const change = takeName(edit, value);
    if (change) void run(async () => { await commitName(change); }, true);
  }

  function closeDrawer() {
    finishInlineName();
    Keyboard.dismiss();
    setDrawer(false);
  }

  function makeNew(kind: 'file' | 'folder', surface: 'list' | 'drawer', selected?: Entry) {
    const rename = takeName();
    closeMenuThen(() => void run(async () => {
      const renamed = await commitName(rename);
      const target = selected ?? await resolveActionFolder();
      if (!target || !inScope(target, prefs.samuel, rootEnabled)) return;
      const previous = documents.Browse;
      if (kind === 'file' && previous && previous.draft !== previous.original) {
        await writeDocument('Browse', previous,
          previous.entry.id === rename?.entry.id && renamed ? renamed : previous.entry);
      }
      const entry = await quickCreate(target, kind);
      goTo(target, surface === 'drawer' && kind === 'folder');
      if (kind === 'file') {
        const instance = ++documentSequence.current;
        setDocuments(latest => ({
          ...latest, Browse: { entry, instance, mode: 'source', original: '', draft: '', slide: true },
        }));
        setSaved(state => ({ ...state, recent: addLocation(state.recent, entry, 30) }));
      }
      beginName(entry, kind === 'file' ? 'title' : surface);
      refresh();
    }, true));
  }

  async function writeDocument(tab: Section, doc: Document, entry = doc.entry) {
    await writeText(entry, doc.draft, doc.encoding, doc.original);
    jobs.saved(entry);
    setDocuments(previous => {
      const current = previous[tab];
      if (current?.instance !== doc.instance) return previous;
      return { ...previous, [tab]: { ...current, original: doc.draft } };
    });
  }

  function saveDocument() {
    if (!document) return;
    void run(async () => {
      await writeDocument(section, document);
      refresh();
    });
  }

  function toClipboard(items: Entry[], transfer: Transfer) {
    setClipboard({ entries: selectionRoots(items), transfer });
    clearSelection();
    setMenu(undefined);
  }

  async function transferEntries(items: Entry[], target: Entry, transfer: Transfer, fromClipboard = false, filesOnly = false) {
    const destination = await resolveEntry(target);
    const changes: EntryChange[] = [];
    const completed = new Set<string>();
    try {
      for (const before of filesOnly ? items : selectionRoots(items)) {
        const entry = await resolveEntry(before);
        if (filesOnly && (entry.folder || entry.symlink || entry.regular === false)) {
          throw new Error(before.name + ' is no longer a regular file.');
        }
        if (transfer === 'move') changes.push({ before, after: await moveEntry(entry, destination) });
        else await copyEntry(entry, destination);
        completed.add(before.id);
      }
    } finally {
      await remapEntries(changes);
      if (fromClipboard && transfer === 'move') {
        const remaining = items.filter(entry => !completed.has(entry.id));
        setClipboard(remaining.length ? { entries: remaining, transfer } : undefined);
      }
      setMoreOpen(false);
      setSelection(current => current.filter(item => !completed.has(item.id)));
      refresh();
    }
  }

  function saveCommand(command: FileCommand) {
    if (commands.some(other => other.id !== command.id && other.name === command.name)) {
      Alert.alert('Choose a different name', command.name + ' already exists in ~/bin.');
      return;
    }
    if (isSessionFolder(command.source) || isSessionFolder(command.destination)) {
      Alert.alert('Choose a persistent folder', 'This folder only grants access until the app closes.');
      return;
    }
    setSaved(state => ({
      ...state,
      commands: state.commands.some(other => other.id === command.id)
        ? state.commands.map(other => other.id === command.id ? command : other)
        : [...state.commands, command],
    }));
    setMenu(undefined);
  }

  function deleteCommand(command: FileCommand) {
    Alert.alert('Remove ' + command.name + '?', 'This removes the command from ~/bin. Your files stay in place.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => setSaved(state => ({
        ...state, commands: state.commands.filter(item => item.id !== command.id),
      })) },
    ]);
  }

  async function commandPlan(command: FileCommand) {
    const [source, destination] = await Promise.all([resolveEntry(command.source), resolveEntry(command.destination)]);
    if (![source, destination].every(entry => entry.folder && inScope(entry, prefs.samuel, rootEnabled))) {
      throw new Error('Choose two accessible folders.');
    }
    const location = async (entry: Entry) => storageAccess?.canonicalPath && /^(file|yhwh-root):/.test(entry.uri)
      ? storageAccess.canonicalPath(entry.uri) : entry.uri.replace(/\/$/, '');
    const [from, to] = await Promise.all([location(source), location(destination)]);
    if (from === to) throw new Error('Choose two different folders.');
    const [items, existing] = await Promise.all([listEntries(source), listEntries(destination)]);
    const plan = planCommand(items, existing, name => matchesGlob(name, command.pattern));
    return { ...plan, source, destination, from, to };
  }

  function previewCommand(command: FileCommand) {
    void run(async () => {
      const plan = await commandPlan(command);
      const { files, skipped, source, destination } = plan;
      const verb = command.transfer === 'move' ? 'Move' : 'Copy';
      const count = files.length + (files.length === 1 ? ' file' : ' files');
      const existing = skipped ? '\n' + skipped + ' already in the destination. Skipping those.' : '';
      if (!files.length) {
        Alert.alert(command.name, (skipped ? 'Nothing new to transfer.' : 'No files match ' + command.pattern + '.') + existing);
        return;
      }
      const summary = [
        entryPath(source) ?? source.name, '→ ' + (entryPath(destination) ?? destination.name), '',
        ...files.slice(0, 8).map(file => file.name),
      ];
      if (files.length > 8) summary.push('… and ' + (files.length - 8) + ' more');
      Alert.alert(command.name, summary.join('\n') + existing, [
        { text: 'Cancel', style: 'cancel' },
        { text: verb + ' ' + count, onPress: () => void run(async () => {
          const current = await commandPlan(command);
          if (current.from !== plan.from || current.to !== plan.to) throw new Error('Folder changed. Run the command again.');
          const confirmed = checkPreview(files, current.files);
          await transferEntries(confirmed, current.destination, command.transfer, false, true);
          Alert.alert(command.name, (command.transfer === 'move' ? 'Moved ' : 'Copied ') + count + '.');
        }) },
      ]);
    });
  }

  function pasteIntoFolder() {
    if (!folder || !clipboard) return;
    closeMenuThen(() => void run(() => transferEntries(clipboard.entries, folder, clipboard.transfer, true)));
  }

  function chooseDestination(items: Entry[], transfer: Transfer) {
    const destination = items[0]?.parent ?? folder;
    if (!destination) return;
    setMoreOpen(false);
    setMenu({ type: 'destination', entries: items, transfer, destination });
  }

  function chooseArchive(items: Entry[]) {
    const destination = items[0]?.parent ?? folder;
    if (!destination) return;
    setName(items.length === 1 ? items[0].name + '.zip' : 'Archive.zip');
    setMoreOpen(false);
    setMenu({ type: 'archive', entries: selectionRoots(items), destination });
  }

  function submitArchive() {
    if (menu?.type !== 'archive' || !name.trim()) return;
    const filename = name.trim();
    const { entries, destination } = menu;
    void run(async () => {
      await archiveEntries(entries, destination, /\.zip$/i.test(filename) ? filename : filename + '.zip');
      clearSelection();
      setMenu(undefined);
      refresh();
    });
  }

  function togglePin(items: Entry[]) {
    const unpin = items.every(item => saved.pins.some(pin => pin.id === item.id));
    setSaved(state => {
      const pins = state.pins.filter(pin => !items.some(item => item.id === pin.id));
      return { ...state, pins: unpin ? pins : [...items, ...pins] };
    });
    setMoreOpen(false);
    setMenu(undefined);
  }

  function hide(item: Entry) {
    const name = item.name.startsWith('.') ? item.name.slice(1) : '.' + item.name;
    closeMenuThen(() => void run(async () => {
      await remap(item, await renameEntry(item, name));
      clearSelection();
      refresh();
    }));
  }

  function rowMenu(entry: Entry) { setMenu({ type: 'entry', entry }); }

  function openIn(entry: Entry) {
    setMoreOpen(false);
    closeMenuThen(() => void run(async () => {
      await openEntryIn(await resolveEntry(entry));
      rememberOpened(entry);
    }, true));
  }

  function fileActions(items: Entry[], photoOnly = false) {
    const item = items.length === 1 ? items[0] : undefined;
    const hasFiles = items.some(entry => !entry.folder && entry.regular !== false);
    const mutable = !photoOnly && items.every(item => item.parent);
    const pinned = items.every(item => saved.pins.some(pin => pin.id === item.id));
    const bookmarked = item && saved.bookmarks.some(bookmark => bookmark.id === item.id);
    return <>
      {hasFiles && items.length > 1 && <RowAction icon={ExternalLink} label="Open in system app"
        onPress={() => withSelection(selected => openFiles(selected, true))} />}
      {hasFiles && !photoOnly && <RowAction icon={ListPlus} label="Save list"
        detail="New list or add to an existing list" onPress={() => moreOpen ? withSelection(saveList) : saveList(items)} />}
      {photoOnly && gallery && <RowAction icon={ListPlus} label="Save image list" onPress={() => saveList(gallery.images)} />}
      {item?.folder && <RowAction icon={ListFilter} label="Create folder view" onPress={() => {
        setMoreOpen(false); setMenu({ type: 'views', initial: newFolderView(item) });
      }} />}
      {mutable && item && <RowAction icon={item.name.startsWith('.') ? Eye : EyeOff}
        label={item.name.startsWith('.') ? 'Unhide' : 'Hide'} onPress={() => hide(item)} />}
      {item && !item.folder && <>
        <RowAction icon={Share2} label="Share" onPress={() => {
          setMoreOpen(false);
          closeMenuThen(() => void run(async () => {
            const entry = await resolveEntry(item);
            await shareAsync(await uriForSharing(entry), { mimeType: entry.mime });
          }));
        }} />
        <RowAction icon={ExternalLink} label="Open in system app" onPress={() => openIn(item)} />
        {!photoOnly && isVideo(item) && <RowAction icon={Video} label="Play in built-in player" onPress={() => {
          setMoreOpen(false);
          closeMenuThen(() => void run(async () => {
            const entry = await resolveEntry(item);
            await showVideo(entry);
          }));
        }} />}
        {!photoOnly && isImage(item) && <RowAction icon={Picture} label="View in gallery" onPress={() => {
          setMoreOpen(false);
          closeMenuThen(() => void run(async () => {
            const entry = await resolveEntry(item);
            await showGallery(entry);
          }));
        }} />}
      </>}
      {item && !photoOnly && <RowAction icon={Bookmark} label={bookmarked ? 'Remove bookmark' : 'Add bookmark'}
        onPress={() => { setMoreOpen(false); toggleBookmark(item); }} />}
      {mutable && <RowAction icon={Archive} label="Compress to ZIP" onPress={() => chooseArchive(items)} />}
      {mutable && <RowAction icon={Pin} label={pinned ? 'Unpin from top' : 'Pin to top'} onPress={() => togglePin(items)} />}
      {item && !photoOnly && <RowAction icon={Search} label="Web search" onPress={() => {
        setMoreOpen(false);
        closeMenuThen(() => void run(() => Linking.openURL('https://www.google.com/search?q=' + encodeURIComponent(item.name))));
      }} />}
      {item && <RowAction icon={Info} label="Properties"
        onPress={() => { setMoreOpen(false); setMenu({ type: 'properties', entry: item }); }} />}
      {mutable && <>
        <RowAction icon={FolderInput} label="Move to" onPress={() => chooseDestination(items, 'move')} />
        <RowAction icon={Copy} label="Copy to" onPress={() => chooseDestination(items, 'copy')} />
      </>}
    </>;
  }

  const root = actionFolder ? entryRoot(actionFolder) : home;
  const places = useMemo(() => saved.bookmarks.filter(entry => inScope(entry, prefs.samuel, rootEnabled)),
    [saved.bookmarks, prefs.samuel, rootEnabled]);
  const commands = useMemo(() => saved.commands.filter(command =>
    inScope(command.source, prefs.samuel, rootEnabled) && inScope(command.destination, prefs.samuel, rootEnabled)),
    [saved.commands, prefs.samuel, rootEnabled]);
  const views = useMemo(() => saved.views.filter(view => viewLocations(view.source)
    .every(entry => inScope(entry, prefs.samuel, rootEnabled))), [saved.views, prefs.samuel, rootEnabled]);
  const recent = useMemo(() => saved.recent.filter(entry => inScope(entry, prefs.samuel, rootEnabled)),
    [saved.recent, prefs.samuel, rootEnabled]);
  const pinIds = useMemo(() => saved.pins.length ? new Set(saved.pins.map(entry => entry.id)) : undefined, [saved.pins]);
  const contents = useMemo(() => {
    if (section === 'Places') return places;
    if (section === 'Recent') return recent;
    if (!browsing || !contentsResult?.items) return noEntries;
    if (activeView?.source.kind === 'list') return contentsResult.items;
    const items = filtered ? contentsResult.items : contentsResult.items.filter(entry => visible(entry, prefs.hidden));
    return sortEntries(items, prefs.sort, prefs.ascending, pinIds);
  }, [section, places, recent, browsing, contentsResult, activeView, filtered, prefs.hidden, prefs.sort, prefs.ascending, pinIds]);
  const selectionIds = useMemo(() => new Set(selection.map(entry => entry.id)), [selection]);
  const clipboardLabel = clipboard ? (clipboard.transfer === 'move' ? 'Move ' : 'Paste ') +
    (clipboard.entries.length === 1 ? clipboard.entries[0].name : clipboard.entries.length + ' items') + ' here' : '';
  const onWelcome = atWelcome && section === 'Browse' && !searching;
  const showList = !document || searching;
  const currentEntry = document?.entry ?? (section === 'Browse' && !onWelcome ? folder : undefined);
  const tabName = actions[section].label;
  const scrollKey = browsing && folder && !searching
    ? JSON.stringify([folder.id, prefs.grid, prefs.sort, prefs.ascending, prefs.hidden, prefs.wrapNames, width])
    : undefined;
  const title = document ? document.entry.name
    : section === 'Browse' ? (onWelcome ? 'YHWH' : folder?.name ?? 'YHWH')
      : tabName;
  const sortLabel = sorts.find(sort => sort.key === prefs.sort)?.label;
  const titleRename = editName?.surface === 'title' && editName.entry.id === document?.entry.id;
  const inlineRename = editName && {
    entry: editName.entry,
    onFinish: (value: string) => finishInlineName(editName, value),
    onDraft: (value: string) => { if (activeName.current === editName) editName.draft = value; },
  };
  const nameless = !!document && /^Nameless(?: \d+)?(?:\.md)?$/i.test(document.entry.name);
  const canOpenEntry = selection.length > 0 || contents.length > 0;
  const shortcuts: Partial<Record<DirectoryCommand, (event: DirectoryShortcutEvent) => void>> =
    browsing && !searching && !editName && !menu && !moreOpen && !showingMedia && !drawer && !busy ? {
      back: trail.back.length ? () => stepDirectory('back') : undefined,
      forward: trail.forward.length ? () => stepDirectory('forward') : undefined,
      parent: folder?.parent ? openParent : undefined,
      open: canOpenEntry ? ({ focusedEntryId }) => {
        if (selection.length) { openSelected(); return; }
        const entry = contents.find(entry => entry.id === focusedEntryId);
        if (entry) openEntry(entry, true);
      } : undefined,
      home: openHome,
      location: promptPath,
    } : {};
  const enabledShortcuts = Object.entries(shortcuts).filter(([, command]) => command).map(([id]) => id).join(' ');
  const runDirectoryShortcut = useEffectEvent((event: DirectoryShortcutEvent) => shortcuts[event.command]?.(event));

  useEffect(() => {
    const subscription = directoryShortcuts?.addListener('onCommand', event => runDirectoryShortcut(event));
    return () => {
      subscription?.remove();
      directoryShortcuts?.setEnabledCommands([]);
    };
  }, []);

  useEffect(() => {
    directoryShortcuts?.setEnabledCommands(enabledShortcuts ? enabledShortcuts.split(' ') : []);
  }, [enabledShortcuts]);

  if (!initialized) {
    return <View style={[screen.boot, { paddingTop: insets.top }]}>
      {starting ? <ActivityIndicator color={colors.lavender} /> : <>
        <Text style={styles.message}>{startupError || 'Could not open storage.'}</Text>
        <Pressable style={styles.button} accessibilityRole="button" onPress={() => setBoot(value => value + 1)}>
          <Text style={styles.buttonText}>Retry</Text>
        </Pressable>
      </>}
    </View>;
  }

  function openSearch() {
    void run(async () => {
      const target = await resolveActionFolder();
      if (!target) return;
      goTo(target);
      setSearching(true);
    });
  }

  const nextMode = document && (document.mode !== 'read' ? 'read' : isMarkdown(document.entry) ? 'live' : 'source');
  const editor = document && (
    <DocumentPane document={document} fontSize={prefs.fontSize} saving={busy}
      imageEnvironment={imageEnvironment} imageLocation={imageLocation}
      onDraft={draft => updateDocument({ draft })} onSave={saveDocument} />
  );
  const cloudAction = !prefs.samuel && <RowAction icon={CloudIcon}
    label={saved.clouds.length ? 'Clouds' : 'Connect to a cloud'}
    onPress={() => setMenu({ type: 'clouds' })} />;
  const addDeviceFolder = Platform.OS === 'ios' && !prefs.samuel &&
    <RowAction icon={FolderOpen} label="Add a device folder" onPress={attachFolder} />;
  const rootAction = rootAccess && <RowAction icon={Shield}
    label={rootEnabled ? 'Turn off root access' : 'Enable root access'}
    detail={rootEnabled ? 'On for this session' : 'Requires superuser approval on a rooted device'}
    onPress={toggleRootAccess} />;
  const viewsAction = <RowAction icon={ListFilter} label="Saved views" detail={views.length ? String(views.length) : undefined}
    onPress={() => setMenu({ type: 'views' })} />;
  function folderRule() {
    if (!folder) return;
    const initial: FolderSource = activeView?.source.kind === 'folder' ? activeView.source : {
      ...newFolderView(folder), pattern: term, recursive: !!term && recursive,
      mode: regex ? 'regex' : /[*?\[\\]/.test(term) ? 'glob' : 'text',
    };
    Keyboard.dismiss();
    setMenu({ type: 'views', initial });
  }
  const ready = !loading && !contentsResult?.error && !currentResults?.pending && !currentResults?.limited;
  const hasFiles = ready && contents.some(item => !item.folder && item.regular !== false);
  const showNavigation = (browsing || onWelcome) && !searching && !selection.length;
  const directoryActions = [
    { glyph: '＠', label: 'Goto', name: 'Go to working bookmark', hint: trail.anchor?.name, onPress: openAnchor, disabled: !trail.anchor },
    { icon: ChevronLeft, label: 'Back', name: 'Back', onPress: () => stepDirectory('back'), disabled: !trail.back.length },
    { icon: ChevronRight, label: 'Forward', name: 'Forward', onPress: () => stepDirectory('forward'), disabled: !trail.forward.length },
    { icon: ChevronUp, label: 'Up', name: 'Parent directory', onPress: openParent, disabled: !folder?.parent },
    { glyph: '～', label: 'Home', name: 'Home directory', onPress: openHome },
    { glyph: '＠', label: 'Set', name: 'Set working bookmark', hint: actionFolder?.name, onPress: setAnchor },
  ];
  const bottomBar = barItems(prefs.bottomBar);
  const trigger: Record<Shortcut, () => void> = {
    Browse: openHome,
    Places: () => openCollection('Places'),
    Recent: () => openCollection('Recent'),
    new: () => setMenu({ type: 'new' }),
    file: () => makeNew('file', 'list'),
    folder: () => makeNew('folder', 'list'),
    search: openSearch,
    views: () => setMenu({ type: 'views' }),
    refresh,
    sort: () => setMenu({ type: 'sort' }),
    layout: () => setPreference({ grid: !prefs.grid }),
    hidden: () => setPreference({ hidden: !prefs.hidden }),
  };
  return (
    <KeyboardAvoidingView style={[screen.safe, !video && { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={screen.frame}>
        <Animated.View style={[screen.main, contentStyle]} accessibilityElementsHidden={drawer || showingMedia || moreOpen}
          pointerEvents={showingMedia ? 'none' : 'auto'}
          importantForAccessibility={drawer || showingMedia || moreOpen ? 'no-hide-descendants' : 'auto'}>
          {selection.length > 0 ? (
            <View style={screen.header}>
              <IconButton icon={X} label="Clear selection" onPress={clearSelection} />
              <Text accessibilityRole="header" style={screen.title}>{selection.length} selected</Text>
              <IconButton icon={CheckSquare} label="Select all" onPress={() => setSelection(contents.filter(entry => !!entry.parent))} />
            </View>
          ) : <View style={screen.header}>
            <IconButton icon={PanelLeftOpen} label="Open ~/bin" onPress={() => {
              Keyboard.dismiss(); setDrawerTab('~/bin'); setDrawer(true);
            }} />
            {activeView ? (
              <Text accessibilityRole="header" style={screen.title} numberOfLines={1}>
                {activeView.name || (activeView.source.kind === 'folder' ? activeView.source.pattern || activeView.source.folder.name : 'Saved list')}
              </Text>
            ) : searching ? (
              <TextInput autoFocus accessibilityLabel="Search files" spellCheck={false}
                placeholder={regex ? 'Regex  ·  \\.jpg$' : 'Name or glob  ·  *.jpg'}
                placeholderTextColor={colors.muted} value={query} onChangeText={setQuery}
                autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={screen.search} />
            ) : titleRename && inlineRename ? (
              <RenameField key={document.instance} label="File name" name={title} onFinish={inlineRename.onFinish}
                onDraft={inlineRename.onDraft} style={screen.titleField} />
            ) : nameless && document ? (
              <Pressable accessibilityRole="button" accessibilityLabel={'Rename ' + title}
                onPress={() => beginName(document.entry, 'title')} style={screen.titleButton}>
                <Text numberOfLines={prefs.wrapNames ? undefined : 1} style={[screen.title, { flex: 0, color: namelessRed }]}>{title}</Text>
              </Pressable>
            ) : !document && section === 'Browse' && !onWelcome && folder ? (
              <PathBreadcrumbs folder={folder} onOpen={goTo}
                onShowAncestors={entries => setMenu({ type: 'ancestors', entries })} />
            ) : <Text accessibilityRole="header" numberOfLines={document && prefs.wrapNames ? undefined : 1}
              style={screen.title}>{title}</Text>}
            {!searching && currentEntry && isRootEntry(currentEntry) && <Text style={styles.label}>Root</Text>}
            {activeView && <IconButton icon={ListFilter} label="Saved views" onPress={() => setMenu({ type: 'views' })} />}
            {searching ? <IconButton icon={X} label={activeView ? 'Close view' : 'Close search'} onPress={leaveSearch} /> :
              <>
                {!showNavigation && <IconButton icon={House} label="Home directory" onPress={openHome} />}
                {nextMode ?
                  <IconButton icon={modeIcons[nextMode]} label={'Switch to ' + modeLabels[nextMode]}
                    onPress={() => updateDocument({ mode: nextMode })} /> :
                  !document && <IconButton icon={Search} label="Search files" onPress={openSearch} />}
                <IconButton icon={EllipsisVertical} label={document ? 'File menu' : tabName + ' menu'}
                  onPress={() => setMenu(document ? { type: 'document', entry: document.entry } : { type: 'browse' })} />
              </>}
          </View>}
          {activeView?.source.kind === 'folder' && !selection.length &&
            !saved.views.some(view => view.source === activeView.source) && <View style={screen.batch}>
              <Pressable accessibilityRole="button" style={screen.sort} onPress={folderRule}>
                <ListPlus size={17} color={colors.lavender} /><Text style={screen.sortText}>Edit or save this view</Text>
              </Pressable>
            </View>}
          {searching && !activeView && !selection.length && <View style={screen.searchOptions}>
            <SearchOption label="Subfolders" checked={recursive} onChange={setRecursive} />
            <SearchOption label="Regex" checked={regex} onChange={setRegex} />
            <IconButton icon={ListFilter} label="Select by name or save search as a view" onPress={folderRule} />
          </View>}
          {showNavigation && <View style={screen.directoryActions}>
            {directoryActions.map(({ icon: Icon, glyph, label, name, hint, onPress, disabled }) => <Pressable key={name}
              accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ disabled: busy || !!disabled }}
              accessibilityHint={hint} disabled={busy || disabled} onPress={onPress}
              style={({ pressed }) => [screen.directoryButton, pressed && styles.highlight, (busy || disabled) && styles.disabled]}>
              <Text style={screen.directoryLabel} adjustsFontSizeToFit numberOfLines={1}>{label}</Text>
              {Icon ? <Icon size={24} color={colors.text} strokeWidth={2.2} /> :
                <Text style={[screen.directoryGlyph, label === 'Set' && { color: colors.gold }]}>{glyph}</Text>}
            </Pressable>)}
          </View>}
          {onWelcome ? <Welcome artwork={prefs.inscriptions} samuel={prefs.samuel}
            onPlaces={() => openCollection('Places')} onHome={openHome} onRefresh={refresh} /> : showList ? (
            <>
              {section === 'Browse' && folder && (
                <View style={screen.listHeader}>
                  <Text style={[styles.label, { flex: 1 }]}>{loading ? 'Working…' :
                    currentResults?.limited ? '1,000+ · Refine search' :
                    currentResults?.pending ? contents.length + ' found…' :
                    contents.length + (contents.length === 1 ? ' item' : ' items')}</Text>
                  {!selection.length && hasFiles && <Pressable accessibilityRole="button"
                    accessibilityLabel="Open all" onPress={() => openFiles(contents)} style={screen.sort}>
                    <Play size={15} color={colors.lavender} /><Text style={screen.sortText}>Open all</Text>
                  </Pressable>}
                  {activeView?.source.kind !== 'list' && <Pressable accessibilityRole="button" accessibilityLabel="Sort files" onPress={() => setMenu({ type: 'sort' })}
                    style={screen.sort}>
                    <Text style={screen.sortText}>{sortLabel}</Text>
                    {prefs.ascending ? <ArrowUp color={colors.lavender} size={13} /> : <ArrowDown color={colors.lavender} size={13} />}
                  </Pressable>}
                  <IconButton icon={prefs.grid ? List : Grid2X2} label={prefs.grid ? 'List view' : 'Grid view'}
                    onPress={() => setPreference({ grid: !prefs.grid })} />
                </View>
              )}
              {searching && !selection.length && !!term && !activeView && <View style={screen.batch}>
                <Pressable accessibilityRole="button" disabled={!hasFiles}
                  onPress={() => { Keyboard.dismiss(); setSelection(filesOnly(contents)); }}
                  style={[screen.sort, !hasFiles && styles.disabled]}>
                  <Text style={screen.sortText}>Select matches</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={folderRule} style={screen.sort}>
                  <Text style={screen.sortText}>Save view</Text>
                </Pressable>
              </View>}
              {!!currentResults?.warnings?.length && <Pressable accessibilityRole="button"
                onPress={() => Alert.alert('View details', currentResults.warnings!.join('\n'))}>
                <Text numberOfLines={2} style={screen.warning}>{currentResults.warnings[0]} · Details</Text>
              </Pressable>}
              {section === 'Recent' && !!recent.length && !selection.length && (
                <View style={screen.listHeader}>
                  <Text style={[styles.label, { flex: 1 }]}>{recent.length} {recent.length === 1 ? 'item' : 'items'}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Clear history" onPress={clearHistory}
                    style={({ pressed }) => [screen.sort, pressed && styles.highlight]}>
                    <Text style={screen.sortText}>Clear history</Text>
                  </Pressable>
                </View>
              )}
              <View style={screen.list}>
                <FileList key={scrollKey ?? tabName} scrollKey={scrollKey} folderScroll={folderScroll}
                  entries={contents} list={tabName} folderId={section === 'Browse' ? folder?.id : undefined}
                  loading={loading} grid={section === 'Browse' && prefs.grid}
                  revision={revision} showHidden={prefs.hidden}
                  empty={section === 'Places' ? 'Bookmarked folders appear here.' :
                    section === 'Recent' ? 'Files you open appear here.' : filtered ? 'No matching files.' : 'This folder is empty.'}
                  search={filtered} error={section === 'Browse' ? contentsResult?.error : undefined}
                  thumbnails={prefs.thumbnails} folderThumbnails={prefs.folderThumbnails} wrapNames={prefs.wrapNames}
                  rename={editName?.surface === 'list' && editName.entry.parent?.id === folder?.id &&
                    section === 'Browse' && !searching ? inlineRename : undefined}
                  onReorder={section === 'Places' ? reorderPlaces : undefined}
                  selection={selectionIds} onSelect={selectEntry}
                  onPress={openListed} onMore={rowMenu} onRefresh={refresh} />
                {section === 'Places' && !prefs.samuel && <View style={screen.placesActions}>
                  {cloudAction}
                  {addDeviceFolder}
                </View>}
              </View>
            </>
          ) : document.slide ? (
            <CreatedDocumentEntrance key={document.instance}>{editor}</CreatedDocumentEntrance>
          ) : <View key={document.instance} style={screen.list}>{editor}</View>}
          {clipboard && !selection.length && !document && !onWelcome && section === 'Browse' && (
            <PasteBar label={clipboardLabel} onPaste={pasteIntoFolder} onClear={() => setClipboard(undefined)} />
          )}
          {selection.length > 0 ? (
            <SelectionToolbar count={selection.length} onOpen={openSelected} onCopy={() => toClipboard(selection, 'copy')}
              onCut={() => toClipboard(selection, 'move')} onDelete={section === 'Places' ? undefined : () => remove(selection)}
              onRename={() => { if (selection.length === 1) { promptRename(selection[0]); clearSelection(); } }}
              moreOpen={moreOpen} onMore={() => setMoreOpen(open => !open)} />
          ) : <View style={screen.tabs}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
              style={{ flex: 1 }} contentContainerStyle={screen.shortcuts}>
              {bottomBar.map(key => {
                const { icon: Icon, label } = actions[key];
                const tab = key === 'Browse' || key === 'Places' || key === 'Recent';
                const active = key === section || (key === 'hidden' && prefs.hidden) || (key === 'layout' && prefs.grid);
                const tint = active ? colors.lavender : key === 'new' ? colors.gold : colors.muted;
                return <Pressable key={key} accessibilityRole={tab ? 'tab' : 'button'}
                  accessibilityState={{ selected: active }} accessibilityLabel={label} onPress={trigger[key]}
                  style={({ pressed }) => [screen.tab, screen.shortcut, (pressed || active) && screen.activeTab]}>
                  <Icon size={19} strokeWidth={1.7} color={tint} />
                  <Text style={[screen.tabLabel, { color: tint }]}>{label}</Text>
                  {tab && documents[key] && <View style={screen.tabDot} />}
                </Pressable>;
              })}
            </ScrollView>
            <Pressable accessibilityRole="button" accessibilityLabel="Settings"
              onPress={() => { Keyboard.dismiss(); setMenu({ type: 'settings' }); }}
              style={({ pressed }) => [screen.tab, screen.gear, pressed && styles.highlight]}>
              <Settings size={19} color={colors.muted} strokeWidth={1.7} />
              <Text style={screen.tabLabel}>Settings</Text>
            </Pressable>
          </View>}
        </Animated.View>
        <Animated.View pointerEvents={drawer ? 'auto' : 'none'}
          accessibilityElementsHidden={!drawer} importantForAccessibility={drawer ? 'auto' : 'no-hide-descendants'}
          style={[screen.drawer, { width: drawerWidth }, drawerStyle]}>
          <View style={screen.drawerTabs}>
            {(['~/bin', 'Files'] as const).map(tab => <Pressable accessibilityRole="tab" key={tab}
              accessibilityState={{ selected: drawerTab === tab }}
              onPress={() => { finishInlineName(); setDrawerTab(tab); }}
              style={[screen.tab, drawerTab === tab && screen.activeTab]}>
              <Text style={[screen.drawerLabel, drawerTab === tab && { color: colors.lavender }]}>{tab}</Text>
            </Pressable>)}
            <IconButton icon={PanelLeftClose} label="Close ~/bin" onPress={closeDrawer} />
          </View>
          {drawerTab === '~/bin' && viewsAction}
          {drawerTab === '~/bin' && <BinDrawer commands={commands} busy={busy}
            onAdd={() => {
              if (folder || home || places.some(item => item.folder)) setMenu({ type: 'command' });
              else void run(async () => { if (await getHome()) setMenu({ type: 'command' }); });
            }}
            onEdit={command => setMenu({ type: 'command', command })}
            onRun={previewCommand} onDelete={deleteCommand}
            onMove={(from, to) => setSaved(state => ({
              ...state, commands: moveVisibleItem(state.commands, commands, from, to),
            }))} />}
          {drawerTab === 'Files' && !root && <RowAction icon={House} label="Open home" onPress={openHome} />}
          {root && <View style={drawerTab === 'Files' ? screen.list : { display: 'none' }}>
            <FileDrawer key={root.id} root={root} open={drawer && drawerTab === 'Files'} selected={document?.entry} revision={revision}
              sort={prefs.sort} ascending={prefs.ascending} showHidden={prefs.hidden}
              thumbnails={prefs.thumbnails} folderThumbnails={prefs.folderThumbnails} wrapNames={prefs.wrapNames}
              rename={editName?.surface === 'drawer' ? inlineRename : undefined}
              onRefresh={refresh} onOpenFile={entry => openEntry(entry, true)}
              onNewFile={target => makeNew('file', 'drawer', target)}
              onNewFolder={target => makeNew('folder', 'drawer', target)}
              onSettings={() => setMenu({ type: 'settings' })} onSort={() => setMenu({ type: 'sort' })} />
          </View>}
        </Animated.View>
        {drawer && <Pressable accessibilityRole="button" accessibilityLabel="Dismiss file drawer" onPress={closeDrawer}
          style={[screen.scrim, { left: drawerWidth }]} />}
        {moreOpen && selection.length > 0 && (
          <SelectionOverflow onClose={() => setMoreOpen(false)}>{fileActions(selection)}</SelectionOverflow>
        )}
        {video && <View style={StyleSheet.absoluteFill}>
          <VideoViewer key={video.entry.id} entry={video.entry} videos={video.videos}
            onClose={() => setVideo(undefined)} onSave={saveList} onChange={rememberOpened}
            onSystemViewer={current => {
              setVideo(undefined);
              void run(() => openSystemVideo(current), true);
            }} />
        </View>}
        {gallery && (
          <View style={StyleSheet.absoluteFill}>
            <Gallery ref={viewer} onSaved={imageSaved} images={gallery.images} initialId={gallery.initialId} wrapNames={prefs.wrapNames}
              onClose={() => setGallery(undefined)} onMore={entry => setMenu({ type: 'photo', entry })} />
          </View>
        )}
      </View>
      <Sheet open={!!menu} fullScreen={menu?.type === 'clouds' || menu?.type === 'bottom-bar' ||
        menu?.type === 'views' || menu?.type === 'open-files'}
        scroll={menu?.type !== 'bottom-bar' && menu?.type !== 'open-files'} title={
        menu?.type === 'views' ? (menu.initial?.kind === 'list' ? 'Save list' : menu.initial ? 'Folder view' : 'Saved views') :
        menu?.type === 'open-files' ? 'Open files' :
        menu?.type === 'bottom-bar' ? 'Bottom bar' :
        menu?.type === 'permissions' ? 'Permissions' :
        menu?.type === 'command' ? (menu.command ? 'Edit command' : 'New command') :
        menu?.type === 'entry' || menu?.type === 'document' || menu?.type === 'photo' ? menu.entry.name :
          menu?.type === 'clouds' ? 'Clouds' : menu?.type === 'settings' ? 'Settings' : menu?.type === 'sort' ? 'Sort files' :
            menu?.type === 'questions' ? 'Hey You! Click Me.' : menu?.type === 'prefix' ? 'Set PREFIX' :
              menu?.type === 'image-paths' ? 'Image paths' :
            menu?.type === 'startup' ? 'Startup folder' : menu?.type === 'ancestors' ? 'Parent folders' :
            menu?.type === 'name' ? 'Rename' :
              menu?.type === 'properties' ? 'Properties' : menu?.type === 'archive' ? 'Compress to ZIP' :
                menu?.type === 'destination' ? (menu.transfer === 'move' ? 'Move to folder' : 'Copy to folder') :
                  menu?.type === 'new' ? 'New' : menu?.type === 'path' ? 'Open path' : tabName
      } onClose={() => setMenu(undefined)} onAfterClose={finishMenuDismissal}
        wrapTitle={prefs.wrapNames && (menu?.type === 'entry' || menu?.type === 'document' || menu?.type === 'photo')}
        editingName={menu?.type === 'name' || menu?.type === 'archive'}
        tall={menu?.type === 'views' || menu?.type === 'open-files' || menu?.type === 'clouds' || menu?.type === 'command' || menu?.type === 'settings' || menu?.type === 'destination' ||
          menu?.type === 'entry' || menu?.type === 'permissions' || menu?.type === 'image-paths'}>
        {menu?.type === 'views' && <ViewEditor views={views} folder={actionFolder} initial={menu.initial}
          initialName={menu.initial === activeView?.source ? activeView?.name : undefined}
          onSave={saveView} onClose={() => setMenu(undefined)} onPreview={previewView} onSelect={selectMatches}
          onDelete={view => {
            if (activeView?.source === view.source) { clearSelection(); leaveSearch(); }
            setSaved(state => ({ ...state, views: state.views.filter(item => item.id !== view.id) }));
          }} />}
        {menu?.type === 'open-files' && <OpenChoices plan={menu.plan} systemOnly={menu.systemOnly}
          onVideo={() => closeMenuThen(() => void run(() => showVideo(menu.plan.videos[0], menu.plan.videos)))}
          onImages={() => closeMenuThen(() => void run(() => showGallery(menu.plan.images[0], menu.plan.images)))}
          onOne={item => {
            if (menu.systemOnly) openIn(item);
            else closeMenuThen(() => void run(async () => {
              const entry = await resolveEntry(item);
              await openResolvedEntry(entry, [entry]);
            }));
          }}
          onShare={() => closeMenuThen(() => void run(() => shareFiles(menu.plan.files, menu.plan.mime)))} />}
        {menu?.type === 'command' && <CommandEditor command={menu.command} showHidden={prefs.hidden}
          folders={[actionFolder, home, trail.anchor, ...places, root].filter((item): item is Entry => !!item?.folder)}
          onSave={saveCommand} />}
        {menu?.type === 'new' && <View style={styles.group}>
          <RowAction icon={FilePenLine} label="File" onPress={() => makeNew('file', 'list')} />
          <RowAction icon={FolderPlus} label="Folder" onPress={() => makeNew('folder', 'list')} />
        </View>}
        {menu?.type === 'browse' && <View style={styles.group}>
          {browsing && folder && <>
            {hasFiles && <RowAction icon={Play} label="Open all" detail="Files in this folder" onPress={() => openFiles(contents)} />}
            <RowAction icon={ListFilter} label="Select by name" detail="Contains, glob or regex · optional subfolders" onPress={folderRule} />
          </>}
          {viewsAction}
          {tabDocument?.parked && <RowAction icon={BookOpen} label={'Return to ' + tabDocument.entry.name} onPress={() => {
            if (section === 'Browse') setAtWelcome(false);
            updateDocument({ parked: false });
            setMenu(undefined);
          }} />}
          {section !== 'Places' && cloudAction}
          {section !== 'Places' && addDeviceFolder}
          {actionFolder && <>
            <RowAction icon={Bookmark}
              label={saved.bookmarks.some(item => item.id === actionFolder.id) ? 'Remove folder bookmark' : 'Bookmark this folder'}
              detail={onWelcome ? actionFolder.name : undefined} onPress={() => toggleBookmark(actionFolder)} />
            {!isRootEntry(actionFolder) && <RowAction icon={House}
              label={startup?.id === actionFolder.id ? 'Use welcome at startup' : 'Open this folder at startup'}
              onPress={() => setStartup(startup?.id === actionFolder.id ? undefined : actionFolder)} />}
            <RowAction icon={RefreshCw} label="Refresh" onPress={() => { refresh(); setMenu(undefined); }} />
          </>}
          <RowAction icon={Settings} label="Settings" onPress={() => setMenu({ type: 'settings' })} />
        </View>}
        {menu?.type === 'path' && <>
          <View style={screen.form}>
            <Text style={styles.label}>Folder path</Text>
            <TextInput autoFocus accessibilityLabel="Folder path" value={path} onChangeText={setPath}
              autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder={directPaths ? '/sdcard/Download' : 'Folder name'} returnKeyType="go"
              placeholderTextColor={colors.muted} style={screen.nameInput} onSubmitEditing={() => openPath(path, true)} />
            {!!pathError && <Text accessibilityLiveRegion="polite" selectable style={screen.pathError}>{pathError}</Text>}
            <Pressable disabled={!path || busy} accessibilityRole="button" onPress={() => openPath(path, true)}
              style={[styles.button, (!path || busy) && styles.disabled]}>
              <Text style={styles.buttonText}>{busy ? 'Working…' : rootEnabled ? 'Open as root' : 'Open'}</Text>
            </Pressable>
            {canUseShellPath && <Pressable disabled={!path || busy} accessibilityRole="button"
              onPress={() => openPath(path, true, true)} style={[styles.button, (!path || busy) && styles.disabled]}>
              <Text style={styles.buttonText}>Open shell path</Text>
            </Pressable>}
          </View>
          {rootAction && <View style={styles.group}>{rootAction}</View>}
        </>}
        {menu?.type === 'sort' && <View style={styles.group}>
          {sorts.map(({ key, label }) => <RowAction key={key} icon={ArrowUpDown} label={label}
            detail={prefs.sort === key ? 'Selected' : undefined}
            onPress={() => { setPreference({ sort: key, ascending: key === 'name' }); setMenu(undefined); }} />)}
          <RowAction icon={prefs.ascending ? ArrowDown : ArrowUp} label={prefs.ascending ? 'Descending' : 'Ascending'}
            onPress={() => { setPreference({ ascending: !prefs.ascending }); setMenu(undefined); }} />
        </View>}
        {menu?.type === 'clouds' && !prefs.samuel && <Clouds
          clouds={saved.clouds} jobs={jobs} selected={menu.selected} picked={menu.picked}
          choose={selected => closeMenuThen(() => void run(async () => {
            const picked = await pickGrantedFolder();
            setMenu({ type: 'clouds', selected, picked: picked ?? undefined });
          }))}
          systemVideoViewer={!!prefs.systemVideoViewer}
          external={(entry, mime) => closeMenuThen(() => void run(() =>
            isVideo(entry) ? openSystemVideo(entry) : openDefaultApp(entry, mime)))}
          current={!atWelcome && folder && !folder.symlink && !isRootEntry(folder) && !isSessionFolder(folder)
            && folder.id !== device?.id && folder.uri !== 'file:///' ? folder : undefined}
          update={clouds => setSaved(state => ({...state, clouds}))}
          open={entry => closeMenuThen(() => openEntry(entry))} />}
        {menu?.type === 'bottom-bar' && <BottomBarEditor items={bottomBar}
          change={bottomBar => setPreference({ bottomBar })} />}
        {menu?.type === 'permissions' && !prefs.samuel && Platform.OS === 'android' && <AndroidPermissions />}
        {menu?.type === 'settings' && <View style={styles.group}>
          {!prefs.samuel && Platform.OS === 'android' && <RowAction icon={Shield} label="Permissions"
            detail="YHWH and VLC" onPress={() => setMenu({ type: 'permissions' })} />}
          <RowAction icon={Video} label="Default video player" detail={prefs.systemVideoViewer ? 'System viewer' : 'Built-in · mixes with background audio'}
            onPress={() => setPreference({ systemVideoViewer: !prefs.systemVideoViewer })} />
          <RowAction icon={PanelBottom} label="Bottom bar" onPress={() => setMenu({ type: 'bottom-bar' })} />
          {cloudAction}
          <RowAction icon={needsPrefixRepair ? TriangleAlert : Info} danger={needsPrefixRepair} label="Hey You! Click Me."
            detail={needsPrefixRepair ? 'PREFIX needs attention' : undefined}
            onPress={() => { setPathError(''); setMenu({ type: 'questions' }); }} />
          <RowAction icon={Picture} label="Image paths" onPress={() => {
            setImageDraft(prefs.imageEnvironment ?? {});
            setMenu({ type: 'image-paths' });
          }} />
          <RowAction icon={Shield} label="Samuel Mode"
            detail={prefs.samuel ? 'On · only the sandbox folder' : 'Off · use device storage'}
            onPress={toggleSamuel} />
          {!prefs.samuel && <RowAction icon={HardDrive}
            label={Platform.OS === 'ios' ? 'Choose device home' : 'Device storage access'}
            detail={device?.name} onPress={() => closeMenuThen(() => void run(async () => {
              const picked = await requestDeviceHome();
              if (!picked) return;
              setDevice(picked);
              setSaved(state => ({ ...state, home: picked }));
              goTo(picked);
            }))} />}
          {rootAction}
          <RowAction icon={House} label="Startup folder" detail={startup?.name ?? 'Welcome screen'}
            onPress={() => setMenu({ type: 'startup' })} />
          <RowAction icon={Picture} label="Wadi el-Hol artwork" detail={prefs.inscriptions ? 'Shown on the home screen' : 'Hidden'}
            onPress={() => setPreference({ inscriptions: !prefs.inscriptions })} />
          <RowAction icon={prefs.grid ? Grid2X2 : List} label="Default layout" detail={prefs.grid ? 'Grid' : 'List'}
            onPress={() => setPreference({ grid: !prefs.grid })} />
          <RowAction icon={Picture} label="File thumbnails" detail={prefs.thumbnails ? 'Shown' : 'Hidden'}
            onPress={() => setPreference({ thumbnails: !prefs.thumbnails })} />
          <RowAction icon={Folder} label="Folder thumbnails" detail={prefs.folderThumbnails ? 'Shown' : 'Hidden'}
            onPress={() => setPreference({ folderThumbnails: !prefs.folderThumbnails })} />
          <RowAction icon={Type} label="Filenames: wrap full vs abbreviate" detail={prefs.wrapNames ? 'Wrap full' : 'Abbreviate'}
            onPress={() => setPreference({ wrapNames: !prefs.wrapNames })} />
          <RowAction icon={Eye} label="Hidden files" detail={prefs.hidden ? 'Shown' : 'Hidden'}
            onPress={() => setPreference({ hidden: !prefs.hidden })} />
          <RowAction icon={BookOpen} label="Open plain text in" detail={modeLabels[prefs.textMode ?? 'source']}
            onPress={() => setPreference({ textMode: prefs.textMode === 'read' ? 'source' : 'read' })} />
          <RowAction icon={modeIcons[markdownMode]} label="Open Markdown in" detail={modeLabels[markdownMode]}
            onPress={() => setPreference({ markdownMode: markdownModes[(markdownModes.indexOf(markdownMode) + 1) % markdownModes.length] })} />
          <RowAction icon={Type} label="Editor text size" detail={prefs.fontSize + ' pt'}
            onPress={() => setPreference({ fontSize: prefs.fontSize >= 22 ? 14 : prefs.fontSize + 2 })} />
        </View>}
        {menu?.type === 'questions' && (needsPrefixRepair ? <View style={styles.group}>
          <Text style={styles.message}>The PREFIX environment variable tells me the main directory where I should look
            for stuff on your system. You have it set to {invalidPrefix || '(empty)'} but it isn't a directory I can open.
            Can I set PREFIX to something else? I'd suggest ~/.global unless you have a different opinion.</Text>
          {!!pathError && <Text style={screen.pathError}>{pathError}</Text>}
          <RowAction icon={House} label="Set it to ~/.global" onPress={() => setPrefix('~/.global', false, true)} />
          <RowAction icon={FolderOpen} label="Set it to somewhere else" onPress={() => {
            setPath(invalidPrefix); setPathError(''); setMenu({ type: 'prefix' });
          }} />
          <RowAction icon={X} label="Do nothing" onPress={() => setMenu(undefined)} />
        </View> : <Text style={styles.message}>No questions right now.</Text>)}
        {menu?.type === 'prefix' && <View style={screen.form}>
          <TextInput accessibilityLabel="PREFIX directory" value={path} onChangeText={setPath}
            autoCapitalize="none" autoCorrect={false} spellCheck={false} style={screen.nameInput}
            onSubmitEditing={() => setPrefix(path)} />
          {!!pathError && <Text accessibilityLiveRegion="polite" style={screen.pathError}>{pathError}</Text>}
          <Pressable disabled={!path || busy} accessibilityRole="button" onPress={() => setPrefix(path)}
            style={[styles.button, (!path || busy) && styles.disabled]}>
            <Text style={styles.buttonText}>Set PREFIX</Text>
          </Pressable>
          {canUseShellPath && <Pressable disabled={!path || busy} accessibilityRole="button"
            onPress={() => setPrefix(path, true)} style={[styles.button, (!path || busy) && styles.disabled]}>
            <Text style={styles.buttonText}>Set PREFIX from shell path</Text>
          </Pressable>}
        </View>}
        {menu?.type === 'image-paths' && <>
          {imageVariables.map(variable => <View key={variable} style={screen.form}>
            <Text style={styles.label}>{variable}</Text>
            <TextInput accessibilityLabel={variable} autoCapitalize="none" autoCorrect={false} spellCheck={false}
              value={imageDraft[variable] ?? systemImageEnvironment[variable] ?? (variable === 'IMAGE_PATH_IS_RECURSIVE' ? '1' : '')}
              onChangeText={value => setImageDraft(current => ({ ...current, [variable]: value }))}
              style={screen.nameInput} />
          </View>)}
          <RowAction icon={CheckSquare} label="Save image paths" onPress={() => {
            setPreference({ imageEnvironment: imageDraft }); setMenu(undefined); Keyboard.dismiss();
          }} />
          <RowAction icon={RefreshCw} label="Use environment defaults" onPress={() => {
            setPreference({ imageEnvironment: undefined }); setMenu(undefined); Keyboard.dismiss();
          }} />
        </>}
        {menu?.type === 'ancestors' && <View style={styles.group}>
          {menu.entries.map(entry => <RowAction key={entry.id} icon={Folder} label={entry.name}
            onPress={() => { setMenu(undefined); goTo(entry); }} />)}
        </View>}
        {menu?.type === 'startup' && <View style={styles.group}>
          <RowAction icon={House} label="Welcome screen" detail={!startup ? 'Selected' : undefined}
            onPress={() => setStartup()} />
          {[folder, home, ...places].filter((entry, index, all): entry is Entry =>
            !!entry?.folder && !isRootEntry(entry) && all.findIndex(other => other?.id === entry.id) === index)
            .map(entry => <RowAction key={entry.id} icon={Folder} label={entry.name}
              detail={startup?.id === entry.id ? 'Selected' : undefined}
              onPress={() => setStartup(entry)} />)}
        </View>}
        {(menu?.type === 'name' || menu?.type === 'archive') && (
          <View style={screen.nameForm}>
            <TextInput accessibilityLabel={menu.type === 'archive' ? 'Archive name' : 'Name'}
              value={name} onChangeText={setName} autoFocus returnKeyType="done"
              autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder="Name"
              placeholderTextColor={colors.muted} style={[screen.nameInput, screen.nameField]}
              onSubmitEditing={menu.type === 'archive' ? submitArchive : submitName} />
            <Pressable disabled={!name.trim() || busy} accessibilityRole="button"
              onPress={menu.type === 'archive' ? submitArchive : submitName}
              style={[styles.button, (!name.trim() || busy) && { opacity: 0.4 }]}>
              <Text style={styles.buttonText}>{menu.type === 'archive' ? 'Compress' : 'Rename'}</Text>
            </Pressable>
          </View>
        )}
        {menu?.type === 'photo' && <View style={styles.group}>{fileActions([menu.entry], true)}</View>}
        {menu?.type === 'properties' && <FileProperties entry={menu.entry} itemCount={propertyCount} />}
        {(menu?.type === 'document' || menu?.type === 'entry') && (() => {
          const { entry } = menu;
          return <>
            {menu.type === 'document' && document && <View style={styles.group}>
              <RowAction icon={X} label="Close file" onPress={() => closeMenuThen(closeDocument)} />
              {isMarkdown(document.entry) && <RowAction icon={Pencil} label="Live Preview"
                onPress={() => { updateDocument({ mode: 'live' }); setMenu(undefined); }} />}
              <RowAction icon={BookOpen} label="Reading view" onPress={() => { updateDocument({ mode: 'read' }); setMenu(undefined); }} />
              <RowAction icon={Code2} label="Source mode" onPress={() => { updateDocument({ mode: 'source' }); setMenu(undefined); }} />
              <RowAction icon={Pin} label={document.pinned ? 'Unpin file' : 'Pin file'}
                onPress={() => { updateDocument({ pinned: !document.pinned }); setMenu(undefined); }} />
            </View>}
            <View style={styles.group}>
              {fileActions([entry])}
            </View>
            <View style={styles.group}>
              {entry.folder && !isRootEntry(entry) && <RowAction icon={House} label="Open this folder at startup"
                onPress={() => setStartup(entry)} />}
              {entry.parent && <>
                <RowAction icon={Pencil} label="Rename" onPress={() => promptRename(entry)} />
                <RowAction icon={Copy} label="Copy" onPress={() => toClipboard([entry], 'copy')} />
                <RowAction icon={Scissors} label="Cut" onPress={() => toClipboard([entry], 'move')} />
                {section !== 'Places' && <RowAction icon={Trash2} label="Delete" danger onPress={() => remove([entry])} />}
              </>}
            </View>
          </>;
        })()}
        {menu?.type === 'destination' && <>
          <Text style={styles.message}>{menu.destination.name}</Text>
          <View style={styles.group}>
            <RowAction icon={FolderInput} label={menu.transfer === 'move' ? 'Move here' : 'Copy here'} onPress={() => {
              const { entries, destination, transfer } = menu;
              setMenu(undefined);
              void run(() => transferEntries(entries, destination, transfer));
            }} />
            {menu.destination.parent && <RowAction icon={ChevronLeft} label="Parent folder"
              onPress={() => setMenu({ ...menu, destination: menu.destination.parent! })} />}
            {[...places, ...(home && !places.some(item => item.id === home.id) ? [home] : [])]
              .filter(item => item.folder && !item.parent && item.id !== entryRoot(menu.destination).id)
              .map(item => <RowAction key={item.id} icon={HardDrive} label={item.name}
                onPress={() => setMenu({ ...menu, destination: item })} />)}
          </View>
          {moveError ? <Text style={styles.message}>{moveError}</Text> : null}
          <View style={styles.group}>
            {moveFolders.filter(item => !menu.entries.some(entry => isWithin(item, entry))).map(item =>
              <RowAction key={item.id} icon={Folder} label={item.name} onPress={() => setMenu({ ...menu, destination: item })} />)}
          </View>
        </>}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

function SearchOption({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void;
}) {
  const Box = checked ? CheckSquare : Square;
  const color = checked ? colors.lavender : colors.muted;
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }}
    onPress={() => onChange(!checked)} style={({ pressed }) => [screen.searchOption, pressed && styles.highlight]}>
    <Box size={17} color={color} />
    <Text style={{ color, fontSize: 14 }}>{label}</Text>
  </Pressable>;
}

const screen = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.rail },
  frame: { flex: 1, overflow: 'hidden' },
  main: { flex: 1, backgroundColor: colors.background },
  directoryActions: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, backgroundColor: colors.rail },
  directoryButton: { flex: 1, minHeight: 52, paddingBottom: 5, gap: 2, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  directoryLabel: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  directoryGlyph: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '600' },
  boot: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, gap: 12 },
  header: {
    flexDirection: 'row', alignItems: 'center', minHeight: 73, paddingHorizontal: 12,
    gap: 3, backgroundColor: colors.rail,
  },
  title: { color: colors.text, flex: 1, fontWeight: '700', fontSize: 26, marginLeft: 4, paddingVertical: 6 },
  titleButton: { flex: 1, minHeight: 48, justifyContent: 'center' },
  titleField: { flex: 1, fontWeight: '700', fontSize: 24, marginLeft: 2 },
  search: {
    flex: 1, minHeight: 44, borderRadius: 10, paddingHorizontal: 11,
    fontSize: 17, color: colors.text, backgroundColor: colors.panel,
  },
  searchOptions: { flexWrap: 'wrap', flexDirection: 'row', justifyContent: 'center', gap: 12, backgroundColor: colors.rail },
  searchOption: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12, gap: 7, borderRadius: 9 },
  batch: { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: colors.rail },
  warning: { color: colors.gold, paddingHorizontal: 20, paddingVertical: 9 },
  listHeader: {
    flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 20, paddingRight: 13,
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, gap: 7,
  },
  sort: { minHeight: 44, paddingHorizontal: 8, gap: 6, flexDirection: 'row', alignItems: 'center' },
  sortText: { color: colors.lavender, fontSize: 14 },
  list: { flex: 1 },
  placesActions: { paddingHorizontal: 12 },
  pathError: { color: colors.danger, fontSize: 14 },
  tabs: {
    flexDirection: 'row', backgroundColor: colors.rail, borderTopWidth: 1,
    borderColor: colors.line, paddingVertical: 6, paddingHorizontal: 8, gap: 5,
  },
  tab: { flex: 1, justifyContent: 'center', alignItems: 'center', minHeight: 53, gap: 4, borderRadius: 13 },
  activeTab: { backgroundColor: colors.selected },
  tabLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  shortcuts: { flexGrow: 1, flexDirection: 'row', gap: 5 },
  shortcut: { flexBasis: 'auto', flexGrow: 1, flexShrink: 0, minWidth: 55, paddingHorizontal: 5 },
  gear: { flex: 0, minWidth: 66, paddingHorizontal: 5 },
  tabDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.gold, position: 'absolute', top: 8, right: 13 },
  drawer: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: colors.rail },
  drawerTabs: {
    flexDirection: 'row', padding: 9, gap: 4, alignItems: 'center',
    borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  drawerLabel: { fontWeight: '700', color: colors.muted, fontSize: 18 },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, backgroundColor: '#0008' },
  form: { gap: 13, padding: 7 },
  nameForm: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingVertical: 4 },
  nameField: { flexGrow: 1, flexBasis: 160, minWidth: 0 },
  nameInput: {
    minHeight: 50, backgroundColor: colors.rail, borderRadius: 10, paddingHorizontal: 13,
    borderWidth: 1, borderColor: colors.line, fontSize: 17, color: colors.text,
  },
});
