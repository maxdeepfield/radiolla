import TrackPlayer, {
  Event,
  State,
  RepeatMode,
  PlaybackState,
  Capability,
} from 'react-native-track-player';
import { Platform } from 'react-native';

type AudioCommonMetadata = {
  title?: string;
  description?: string;
  subtitle?: string;
};

type AudioMetadata = AudioCommonMetadata & {
  raw?: {
    commonKey?: string;
    key?: string;
    value?: unknown;
  }[];
};

export type TrackPlayerServiceCallbacks = {
  onMetadata?: (title: string) => void;
  onEnded?: () => void;
};

let serviceCallbacks: TrackPlayerServiceCallbacks = {};
let metadataListenersRegistered = false;
let playbackListenersRegistered = false;

export function setTrackPlayerCallbacks(
  callbacks: TrackPlayerServiceCallbacks
) {
  serviceCallbacks = callbacks;
}

export type RemoteHandlers = {
  onPlay?: () => void;
  onPause?: () => void;
  onStop?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
};

let remoteHandlers: RemoteHandlers = {};
let remoteListenersRegistered = false;

export function setRemoteHandlers(handlers: RemoteHandlers) {
  remoteHandlers = handlers;
}

function remotePlay() {
  if (remoteHandlers.onPlay) return remoteHandlers.onPlay();
  void resumeStream();
}

function remoteStop() {
  if (remoteHandlers.onStop) return remoteHandlers.onStop();
  void stopStream();
}

export async function PlaybackService(): Promise<void> {
  if (remoteListenersRegistered) return;
  remoteListenersRegistered = true;
  // AudioContext owns playback when mounted. A second native command can
  // otherwise clear or restart the station it just selected.
  TrackPlayer.addEventListener(Event.RemotePlay, remotePlay);
  TrackPlayer.addEventListener(Event.RemoteStop, remoteStop);
  TrackPlayer.addEventListener(Event.RemotePause, () => {
    if (Platform.OS === 'android') return remoteStop();
    if (remoteHandlers.onPause) return remoteHandlers.onPause();
    void pauseStream();
  });
  TrackPlayer.addEventListener(Event.RemotePlayPause, async () => {
    const state = await getPlayerState();
    if (state && isPlaybackActive(state)) remoteStop();
    else remotePlay();
  });
  TrackPlayer.addEventListener(Event.RemoteNext, () => {
    remoteHandlers.onNext?.();
  });
  TrackPlayer.addEventListener(Event.RemotePrevious, () => {
    remoteHandlers.onPrevious?.();
  });
  TrackPlayer.addEventListener(Event.RemoteDuck, () => {
    TrackPlayer.pause().catch(() => undefined);
  });
}

let isSetup = false;

function cleanMetadataValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\0+$/, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function parseStreamTitle(value: string): string | null {
  const match = value.match(/StreamTitle='([^']*)'/i);
  return cleanMetadataValue(match ? match[1] : value);
}

function getCommonMetadataTitle(
  metadata: AudioCommonMetadata | undefined
): string | null {
  if (!metadata) return null;
  return (
    cleanMetadataValue(metadata.title) ||
    cleanMetadataValue(metadata.description) ||
    cleanMetadataValue(metadata.subtitle)
  );
}

function getTimedMetadataTitle(metadata: AudioMetadata[]): string | null {
  for (const item of metadata) {
    const commonTitle = getCommonMetadataTitle(item);
    if (commonTitle) return commonTitle;

    for (const rawEntry of item.raw ?? []) {
      const key =
        `${rawEntry.commonKey ?? ''} ${rawEntry.key ?? ''}`.toLowerCase();
      const value = cleanMetadataValue(rawEntry.value);
      if (!value) continue;

      if (key.includes('streamtitle')) {
        return parseStreamTitle(value);
      }
      if (key.includes('title')) {
        return cleanMetadataValue(value);
      }
    }
  }

  for (const item of metadata) {
    for (const rawEntry of item.raw ?? []) {
      const value = cleanMetadataValue(rawEntry.value);
      if (value?.includes("StreamTitle='")) {
        return parseStreamTitle(value);
      }
    }
  }

  return null;
}

function emitMetadataTitle(title: string | null) {
  if (title) {
    serviceCallbacks.onMetadata?.(title);
  }
}

function registerMetadataListeners() {
  if (metadataListenersRegistered) return;

  TrackPlayer.addEventListener(Event.MetadataCommonReceived, event => {
    emitMetadataTitle(getCommonMetadataTitle(event.metadata));
  });

  TrackPlayer.addEventListener(Event.MetadataTimedReceived, event => {
    emitMetadataTitle(getTimedMetadataTitle(event.metadata));
  });

  TrackPlayer.addEventListener(Event.MetadataChapterReceived, event => {
    emitMetadataTitle(getTimedMetadataTitle(event.metadata));
  });

  metadataListenersRegistered = true;
}

function registerPlaybackListeners() {
  if (playbackListenersRegistered) return;
  if (Platform.OS === 'android') {
    TrackPlayer.addEventListener(Event.PlaybackState, ({ state }) => {
      // Ready can arrive immediately before Playing during preparation.
      if (state === State.Ready) return;
      void updateControls(isPlaybackActive(state)).catch(error => {
        console.warn('Failed to update media controls:', error);
      });
    });
  }
  TrackPlayer.addEventListener(Event.PlaybackQueueEnded, () => {
    serviceCallbacks.onEnded?.();
  });
  playbackListenersRegistered = true;
}

function isPlaybackActive(state: State) {
  return (
    state === State.Playing ||
    state === State.Buffering ||
    state === State.Loading
  );
}

let showingStop: boolean | undefined;

async function updateControls(active: boolean) {
  if (showingStop === active) return;
  showingStop = active;
  try {
    await TrackPlayer.updateOptions({
      capabilities: [
        Capability.SkipToPrevious,
        Capability.Play,
        Capability.Stop,
        Capability.SkipToNext,
      ],
      // Media3 maps Play to a combined Play/Pause command. Only advertise
      // it when inactive so Android can show our Stop action while playing.
      notificationCapabilities: [
        Capability.SkipToPrevious,
        active ? Capability.Stop : Capability.Play,
        Capability.SkipToNext,
      ],
    });
  } catch (error) {
    showingStop = undefined;
    throw error;
  }
}

function isAlreadyInitializedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes('already been initialized');
}

export async function setupTrackPlayer(): Promise<void> {
  if (Platform.OS === 'web') return; // Guard against Web execution
  if (isSetup) {
    registerMetadataListeners();
    registerPlaybackListeners();
    return;
  }

  try {
    await TrackPlayer.setupPlayer({}).catch(error => {
      if (!isAlreadyInitializedError(error)) throw error;
    });

    await TrackPlayer.setRepeatMode(RepeatMode.Off);
    registerMetadataListeners();
    registerPlaybackListeners();
    const state = await getPlayerState();
    await updateControls(state !== null && isPlaybackActive(state));
    isSetup = true;
  } catch (error) {
    console.error('Failed to setup TrackPlayer:', error);
  }
}

export async function playStream(
  url: string,
  title: string,
  artist: string = 'Radiolla',
  isLiveStream: boolean = true
): Promise<void> {
  if (Platform.OS === 'web') return; // Guard against Web execution

  try {
    const track = {
      id: 'current-stream',
      url,
      title,
      artist,
      isLiveStream,
    };
    if (Platform.OS === 'android') {
      // Replace the single item in place. An empty queue makes Android
      // remove the media panel between Previous/Next or Stop/Play.
      await TrackPlayer.load(track);
    } else {
      await TrackPlayer.reset();
      await TrackPlayer.add(track);
    }
    await TrackPlayer.play();
  } catch (error) {
    console.error('TrackPlayer playStream failed:', error);
    throw error;
  }
}

export async function stopStream(): Promise<void> {
  if (Platform.OS === 'web') return; // Guard against Web execution

  try {
    await TrackPlayer.stop();
    // Clearing the queue removes Android's notification and its Play button.
    if (Platform.OS !== 'android') await TrackPlayer.reset();
  } catch (error) {
    console.error('TrackPlayer stopStream failed:', error);
  }
}

export async function pauseStream(): Promise<void> {
  if (Platform.OS === 'web') return; // Guard against Web execution

  try {
    await TrackPlayer.pause();
  } catch (error) {
    console.error('TrackPlayer pauseStream failed:', error);
  }
}

export async function resumeStream(): Promise<void> {
  if (Platform.OS === 'web') return; // Guard against Web execution

  try {
    await TrackPlayer.play();
  } catch (error) {
    console.error('TrackPlayer resumeStream failed:', error);
  }
}

export async function setTrackPlayerVolume(volume: number): Promise<void> {
  if (Platform.OS === 'web') return; // Guard against Web execution

  try {
    await TrackPlayer.setVolume(volume);
  } catch (error) {
    console.error('TrackPlayer setVolume failed:', error);
  }
}

export async function seekTrackPlayerTo(position: number): Promise<void> {
  if (Platform.OS === 'web') return;
  await TrackPlayer.seekTo(Math.max(0, position));
}

export async function getTrackPlayerProgress(): Promise<{
  position: number;
  duration: number;
}> {
  if (Platform.OS === 'web') return { position: 0, duration: 0 };
  try {
    const progress = await TrackPlayer.getProgress();
    return {
      position: Number.isFinite(progress.position) ? progress.position : 0,
      duration: Number.isFinite(progress.duration) ? progress.duration : 0,
    };
  } catch {
    return { position: 0, duration: 0 };
  }
}

export async function getPlayerState(): Promise<State | null> {
  if (Platform.OS === 'web') return null; // Guard against Web execution

  try {
    return await TrackPlayer.getPlaybackState().then(
      (state: PlaybackState) => state.state
    );
  } catch {
    return null;
  }
}

export { State as TrackPlayerState };
