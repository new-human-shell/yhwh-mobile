import { requireOptionalNativeModule } from 'expo';

export type FolderGrant = { uri: string; bookmark?: string };
export type ImageEnvironment = Partial<Record<'IMAGE_PATH' | 'IMAGE_PATH_IS_RECURSIVE' | 'PREFIX' | 'PREFIXES', string>>;
export type ListedEntry = {
  uri: string;
  name: string;
  folder: boolean;
  size?: number;
  modified?: number;
  mime?: string;
  symlink?: boolean;
  regular?: boolean;
};

type StorageAccessModule = {
  imageEnvironment?(): Promise<ImageEnvironment>;
  evaluateShellPath?(expression: string, cwd: string | null, home: string | null, environment: ImageEnvironment): Promise<string>;
  getHome?(): Promise<string | null>;
  hasVlc?(): Promise<boolean>;
  openStorageSettings?(target: 'yhwh' | 'vlc' | 'vlc-details'): Promise<void>;
  requestHome?(): Promise<string | null>;
  createSharedChild?(parentUri: string, name: string, directory: boolean): string;
  pickFolder?(): Promise<FolderGrant | null>;
  restoreFolder?(bookmark: string): Promise<FolderGrant | null>;
  localFolderSummary?(folderUri: string, showHidden: boolean, extensions: string[]): Promise<{ count: number; cover?: ListedEntry }>;
  listFolder?(folderUri: string): Promise<ListedEntry[] | null>;
  statPath?(uri: string): Promise<ListedEntry>;
  rotateImage?(uri: string, turns: number, expectedSize: number | null, expectedModified: number | null): Promise<ListedEntry>;
  canonicalPath?(uri: string): Promise<string>;
  requestRoot?(): Promise<string>;
  releaseRoot?(): Promise<void>;
  createPathChild?(parentUri: string, name: string, directory: boolean): Promise<ListedEntry>;
  readFilePrefix?(uri: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer>>;
  writeRootBytes?(uri: string, data: Uint8Array): Promise<void>;
  deletePath?(uri: string): Promise<void>;
  movePath?(uri: string, parentUri: string, name: string): Promise<ListedEntry>;
  copyPathContents?(sourceUri: string, targetUri: string): Promise<void>;
  copyPathLink?(sourceUri: string, parentUri: string, name: string): Promise<ListedEntry>;
  pdfPage?(fileUri: string, page: number): Promise<{ uri: string; pages: number }>;
  prepareMixedVideoAudio?(): Promise<void>;
  videoThumbnail?(fileUri: string): Promise<string | null>;
  sharedContentUri?(fileUri: string): Promise<string | null>;
  shareFiles?(uris: string[], mimeType: string): Promise<boolean>;
  openFile?(contentUri: string, mimeType: string, chooser: boolean, name: string): Promise<'offer-vlc' | 'opened' | 'no-handler' | 'cannot-grant'>;
  openIn?(fileUri: string, mimeType: string): Promise<boolean>;
};

export default requireOptionalNativeModule<StorageAccessModule>('YhwhStorageAccess');
