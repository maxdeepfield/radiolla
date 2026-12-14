import { NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { LocalAudioFile } from './localAudioFiles';

declare class AudioOpenModule extends NativeModule<{
  onOpenAudio: () => void;
}> {
  consumePending(): Promise<LocalAudioFile | null>;
}

export function listenForAndroidAudio(
  open: (file: LocalAudioFile) => Promise<void>,
  onError: (message: string) => void
) {
  if (Platform.OS !== 'android') return;
  const audio = requireOptionalNativeModule<AudioOpenModule>('RadiollaAudio');
  if (!audio) return;

  let active = true;
  const consume = async () => {
    try {
      const file = await audio.consumePending();
      if (active && file) await open(file);
    } catch {
      if (active)
        onError('Unable to open this track. Try Menu → Add audio files.');
    }
  };
  // Subscribe before checking the cold-start intent so an open can't be lost
  // between the initial read and a second file selection.
  const subscription = audio.addListener('onOpenAudio', consume);
  void consume();
  return () => {
    active = false;
    subscription.remove();
  };
}
