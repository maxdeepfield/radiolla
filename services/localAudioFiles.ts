import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';

export const SUPPORTED_AUDIO_EXTENSIONS = [
  'mp3',
  'aac',
  'm4a',
  'wav',
  'ogg',
  'flac',
] as const;

export type LocalAudioFile = {
  name: string;
  url: string;
};

type DesktopAudioFiles = {
  pick: () => Promise<LocalAudioFile[]>;
  prepare: (path: string) => Promise<string | null>;
  resolveDrop: (files: File[]) => Promise<LocalAudioFile[]>;
  consumePending: () => Promise<LocalAudioFile[]>;
  loadPlaylist: () => Promise<string | null>;
  savePlaylist: (playlist: string) => Promise<void>;
  onOpen: (callback: (files: LocalAudioFile[]) => void) => () => void;
};

export function getDesktopAudioFiles(): DesktopAudioFiles | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  return (
    (window as Window & { radiollaFiles?: DesktopAudioFiles }).radiollaFiles ??
    null
  );
}

export function hasAudioExtension(name: string): boolean {
  const extension = name.split('.').pop()?.toLowerCase();
  return SUPPORTED_AUDIO_EXTENSIONS.some(supported => supported === extension);
}

export async function pickLocalAudioFiles(): Promise<LocalAudioFile[]> {
  const desktop = getDesktopAudioFiles();
  if (desktop) return desktop.pick();

  const result = await DocumentPicker.getDocumentAsync({
    type: 'audio/*',
    multiple: true,
    copyToCacheDirectory: false,
  });
  if (result.canceled) return [];

  return result.assets.map(asset => ({
    name: asset.name,
    url: asset.uri,
  }));
}

export async function prepareLocalAudioUrl(pathOrUri: string): Promise<string> {
  const desktop = getDesktopAudioFiles();
  if (!desktop) return pathOrUri;

  const result = await desktop.prepare(pathOrUri);
  if (!result) {
    throw new Error(
      'Audio file unavailable. Check that it is still in the same folder.'
    );
  }
  return result;
}
