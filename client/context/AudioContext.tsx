import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  ReactNode,
} from 'react';
import { Platform } from 'react-native';
import {
  getAudioService,
  initializeAudioMode,
  AudioService,
} from '../../services/audioService';
import {
  addBluetoothAudioConnectedListener,
  isBluetoothAutoPlayAvailable,
  startBluetoothAutoPlayListener,
} from '../../services/bluetoothAutoPlay';
import {
  loadLastStation,
  loadPlaybackVolume,
  saveLastStation,
  savePlaybackVolume,
  PersistedStation,
  saveStationLibrary,
} from '../../services/playbackPreferences';
import { useSettings } from './SettingsContext';
import { setRemoteHandlers } from '../../services/trackPlayerService';
import { prepareLocalAudioUrl } from '../../services/localAudioFiles';

export type Station = {
  id: string;
  name: string;
  url: string;
  type?: 'stream' | 'file';
};

export type PlaybackState = 'idle' | 'loading' | 'playing' | 'paused';

interface ElectronWindow extends Window {
  ipcRenderer?: {
    invoke: (channel: string, streamUrl: string) => Promise<unknown>;
  };
}

const ipcRenderer =
  typeof window !== 'undefined'
    ? (window as ElectronWindow).ipcRenderer
    : undefined;

type AudioContextType = {
  currentStation: Station | null;
  playbackState: PlaybackState;
  nowPlayingTrack: string | null;
  streamError: string | null;
  volume: number;
  position: number;
  duration: number;
  playStation: (station: Station) => Promise<void>;
  stopPlayback: () => Promise<void>;
  setVolume: (vol: number) => Promise<void>;
  seekTo: (position: number) => Promise<void>;
  handlePrimaryControl: () => void;
  audioServiceRef: React.MutableRefObject<AudioService | null>;
};

const AudioContext = createContext<AudioContextType | null>(null);

function resolvePersistedStation(
  station: PersistedStation | null,
  stations: Station[]
): Station | null {
  if (!station) return null;
  const savedStation =
    stations.find(item => item.id === station.id) ||
    stations.find(item => item.url === station.url);

  return savedStation || station;
}

export function AudioProvider({
  children,
  stations,
}: {
  children: ReactNode;
  stations: Station[];
}) {
  const { autoPlayOnBluetooth } = useSettings();
  const [currentStation, setCurrentStation] = useState<Station | null>(null);
  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle');
  const [nowPlayingTrack, setNowPlayingTrack] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [volume, setVolumeState] = useState(1.0);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  const audioServiceRef = useRef<AudioService | null>(null);
  const initializationRef = useRef<Promise<void> | null>(null);
  const metadataIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const metadataStreamUrlRef = useRef<string | null>(null);
  const playStationRef = useRef<(station: Station) => void>(() => {});
  const currentStationRef = useRef<Station | null>(null);
  const playbackStateRef = useRef<PlaybackState>('idle');
  const volumeRef = useRef(1);
  const volumeChangedRef = useRef(false);
  const stationsRef = useRef<Station[]>(stations);
  const autoPlayOnBluetoothRef = useRef(autoPlayOnBluetooth);
  const bluetoothAutoPlayTriggeredAtRef = useRef(0);

  const playQueueRef = useRef<Promise<void>>(Promise.resolve());
  const requestedStationRef = useRef<Station | null>(null);
  const playRequestRef = useRef(0);

  const setPlaybackStateSynced = (nextState: PlaybackState) => {
    playbackStateRef.current = nextState;
    setPlaybackState(nextState);
  };

  useEffect(() => {
    currentStationRef.current = currentStation;
  }, [currentStation]);

  useEffect(() => {
    playbackStateRef.current = playbackState;
  }, [playbackState]);

  useEffect(() => {
    stationsRef.current = stations;
  }, [stations]);

  useEffect(() => {
    saveStationLibrary(stations).catch(() => undefined);
  }, [stations]);

  useEffect(() => {
    autoPlayOnBluetoothRef.current = autoPlayOnBluetooth;
  }, [autoPlayOnBluetooth]);

  // Fetch ICY metadata from stream
  const fetchStreamMetadata = async (streamUrl: string) => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(streamUrl, {
        method: 'GET',
        headers: { 'Icy-MetaData': '1' },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const icyMetaInt = response.headers.get('icy-metaint');
      if (!icyMetaInt) return null;

      const metaInt = parseInt(icyMetaInt, 10);
      const reader = response.body?.getReader();
      if (!reader) return null;

      let bytesRead = 0;
      const chunks: Uint8Array[] = [];

      while (bytesRead < metaInt + 4081) {
        const { value, done } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        bytesRead += value.length;
        if (bytesRead > metaInt) break;
      }
      reader.cancel();

      const allBytes = new Uint8Array(bytesRead);
      let offset = 0;
      for (const chunk of chunks) {
        allBytes.set(chunk, offset);
        offset += chunk.length;
      }

      if (allBytes.length <= metaInt) return null;

      const metaLength = allBytes[metaInt] * 16;
      if (metaLength === 0) return null;

      const metaBytes = allBytes.slice(metaInt + 1, metaInt + 1 + metaLength);
      const metaStr = new TextDecoder('utf-8')
        .decode(metaBytes)
        .replace(/\0+$/, '');

      const match = metaStr.match(/StreamTitle='([^']*)'/);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  };

  const getStreamMetadata = async (
    streamUrl: string
  ): Promise<string | null> => {
    if (Platform.OS === 'web' && ipcRenderer?.invoke) {
      try {
        const metadata = await ipcRenderer.invoke(
          'fetch-stream-metadata',
          streamUrl
        );
        return typeof metadata === 'string' ? metadata : null;
      } catch {
        return null;
      }
    }
    return fetchStreamMetadata(streamUrl);
  };

  const startMetadataPolling = (streamUrl: string) => {
    metadataStreamUrlRef.current = streamUrl;
    if (metadataIntervalRef.current) {
      clearInterval(metadataIntervalRef.current);
    }
    if (Platform.OS !== 'web') {
      metadataIntervalRef.current = null;
      return;
    }
    getStreamMetadata(streamUrl).then(track => {
      if (metadataStreamUrlRef.current === streamUrl) {
        setNowPlayingTrack(track);
      }
    });
    metadataIntervalRef.current = setInterval(async () => {
      const track = await getStreamMetadata(streamUrl);
      if (metadataStreamUrlRef.current === streamUrl) {
        setNowPlayingTrack(track);
      }
    }, 15000);
  };

  const stopMetadataPolling = () => {
    metadataStreamUrlRef.current = null;
    if (metadataIntervalRef.current) {
      clearInterval(metadataIntervalRef.current);
      metadataIntervalRef.current = null;
    }
    setNowPlayingTrack(null);
  };

  const stopPlayback = async () => {
    const request = ++playRequestRef.current;
    requestedStationRef.current = null;
    stopMetadataPolling();
    const audioService = audioServiceRef.current;
    try {
      if (audioService) {
        await audioService.stop();
      }
    } catch {
      // ignore
    }
    if (playRequestRef.current !== request) return;
    setPlaybackStateSynced('idle');
    setPosition(0);
    setDuration(0);
  };

  const getLastPlayableStation = async (
    fallbackToFirstStation: boolean = false
  ): Promise<Station | null> => {
    const immediateStation = currentStationRef.current;
    if (immediateStation) return immediateStation;

    const storedStation = await loadLastStation().catch(() => null);
    const resolvedStation = resolvePersistedStation(
      storedStation,
      stationsRef.current
    );
    if (resolvedStation) return resolvedStation;

    return fallbackToFirstStation ? (stationsRef.current[0] ?? null) : null;
  };

  const startLastStationPlayback = async (
    fallbackToFirstStation: boolean = false
  ) => {
    if (
      playbackStateRef.current === 'playing' ||
      playbackStateRef.current === 'loading'
    ) {
      return;
    }

    const target = await getLastPlayableStation(fallbackToFirstStation);
    if (target) {
      playStationRef.current(target);
    }
  };

  const playStation = async (station: Station) => {
    const request = ++playRequestRef.current;
    const isCurrentRequest = () => playRequestRef.current === request;
    if (Platform.OS === 'web' && playbackStateRef.current === 'loading') {
      // Interrupt a pending HTMLAudioElement.play() before queueing another file.
      void audioServiceRef.current?.stop();
    }
    requestedStationRef.current = station;
    stopMetadataPolling();
    setStreamError(null);
    setPlaybackStateSynced('loading');
    setNowPlayingTrack(null);
    setCurrentStation(station);
    currentStationRef.current = station;
    setPosition(0);
    setDuration(0);

    const queuedPlay = playQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        await initializationRef.current;
        if (!isCurrentRequest()) return;

        try {
          const audioService = audioServiceRef.current;
          if (!audioService) {
            throw new Error('Audio service not initialized');
          }

          const isFile = station.type === 'file';
          let playbackUrl = station.url;
          if (isFile) {
            await audioService.stop();
            if (!isCurrentRequest()) return;
            playbackUrl = await prepareLocalAudioUrl(station.url);
            if (!isCurrentRequest()) return;
          }
          await audioService.play(playbackUrl, station.name, isFile);

          if (!isCurrentRequest()) {
            await audioService.stop();
            return;
          }

          setPlaybackStateSynced('playing');
          saveLastStation(station).catch(() => undefined);
          if (station.type === 'file') {
            stopMetadataPolling();
          } else {
            startMetadataPolling(station.url);
          }
        } catch (error) {
          if (!isCurrentRequest()) return;

          setPlaybackStateSynced('idle');
          stopMetadataPolling();
          setStreamError(
            station.type === 'file'
              ? error instanceof Error
                ? error.message
                : 'Unable to play this audio file.'
              : 'Unable to play the stream. Check the URL and try again.'
          );
        }
      });

    playQueueRef.current = queuedPlay;
    await queuedPlay;
  };

  playStationRef.current = playStation;

  const setVolume = async (newVolume: number) => {
    const clamped = Math.max(0, Math.min(1, newVolume));
    volumeChangedRef.current = true;
    volumeRef.current = clamped;
    setVolumeState(clamped);
    const audioService = audioServiceRef.current;
    if (audioService) {
      try {
        audioService.setVolume(clamped);
      } catch {
        // ignore volume change errors
      }
    }
  };

  const seekTo = async (nextPosition: number) => {
    const audioService = audioServiceRef.current;
    if (!audioService || currentStationRef.current?.type !== 'file') return;
    const clamped = Math.max(
      0,
      Math.min(duration || nextPosition, nextPosition)
    );
    await audioService.seekTo(clamped);
    setPosition(clamped);
  };

  const handlePrimaryControl = async () => {
    const target = currentStationRef.current;
    if (!target) return;
    const state = playbackStateRef.current;
    if (state === 'playing' || state === 'loading') {
      if (target.type === 'file' && state === 'playing') {
        await audioServiceRef.current?.pause();
        setPlaybackStateSynced('paused');
      } else {
        await stopPlayback();
      }
    } else if (state === 'paused' && target.type === 'file') {
      const request = playRequestRef.current;
      try {
        await audioServiceRef.current?.resume();
        if (request === playRequestRef.current)
          setPlaybackStateSynced('playing');
      } catch {
        if (request !== playRequestRef.current) return;
        await stopPlayback();
        setStreamError('Unable to resume this audio file.');
      }
    } else {
      await playStation(target);
    }
  };

  // Initialize audio service
  useEffect(() => {
    const bootstrap = async () => {
      try {
        const storedVolume = await loadPlaybackVolume();
        if (!volumeChangedRef.current) {
          volumeRef.current = storedVolume;
          setVolumeState(storedVolume);
        }

        await initializeAudioMode();
        audioServiceRef.current = getAudioService();
        await audioServiceRef.current.setVolume(volumeRef.current);

        audioServiceRef.current.setCallbacks({
          onMetadata: title => {
            if (
              requestedStationRef.current &&
              playbackStateRef.current !== 'idle'
            ) {
              setNowPlayingTrack(title);
            }
          },
          onEnded: () => {
            const active = currentStationRef.current;
            if (
              !active ||
              active.type !== 'file' ||
              playbackStateRef.current !== 'playing'
            )
              return;
            const currentIndex = stationsRef.current.findIndex(
              station => station.id === active.id
            );
            const nextStation =
              currentIndex >= 0
                ? stationsRef.current[currentIndex + 1]
                : undefined;
            if (nextStation) {
              playStationRef.current(nextStation);
            } else {
              setPlaybackStateSynced('idle');
            }
          },
        });

        setRemoteHandlers({
          onPlay: () => {
            const target = currentStationRef.current;
            if (target) playStationRef.current(target);
          },
          onPause: () => {
            audioServiceRef.current?.pause().then(() => {
              setPlaybackStateSynced('paused');
            });
          },
          onStop: () => {
            stopPlayback();
          },
          onNext: () => {
            const active = currentStationRef.current;
            const list = stationsRef.current;
            if (!list.length) return;
            const idx = active ? list.findIndex(s => s.id === active.id) : -1;
            const next = list[(idx + 1 + list.length) % list.length];
            if (next) playStationRef.current(next);
          },
          onPrevious: () => {
            const active = currentStationRef.current;
            const list = stationsRef.current;
            if (!list.length) return;
            const idx = active ? list.findIndex(s => s.id === active.id) : 0;
            const prev = list[(idx - 1 + list.length) % list.length];
            if (prev) playStationRef.current(prev);
          },
        });
      } catch (e) {
        console.warn('Bootstrap failed:', e);
      }
    };

    initializationRef.current = bootstrap();

    return () => {
      stopPlayback();
    };
  }, []);

  useEffect(() => {
    if (currentStation?.type !== 'file' || playbackState === 'idle') {
      return;
    }

    let active = true;
    const updateProgress = async () => {
      const progress = await audioServiceRef.current?.getProgress();
      if (!active || !progress) return;
      setPosition(progress.position);
      setDuration(progress.duration);
    };
    updateProgress();
    const interval = setInterval(updateProgress, 500);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [currentStation?.id, currentStation?.type, playbackState]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !isBluetoothAutoPlayAvailable()) return;

    const triggerBluetoothAutoPlay = () => {
      if (!autoPlayOnBluetoothRef.current) return;

      const now = Date.now();
      if (now - bluetoothAutoPlayTriggeredAtRef.current < 10000) return;

      bluetoothAutoPlayTriggeredAtRef.current = now;
      startLastStationPlayback();
    };

    startBluetoothAutoPlayListener().catch(error => {
      console.warn('Bluetooth auto-play listener failed:', error);
    });

    const subscription = addBluetoothAudioConnectedListener(() => {
      triggerBluetoothAutoPlay();
    });

    return () => {
      subscription?.remove();
    };
  }, []);

  const value: AudioContextType = {
    currentStation,
    playbackState,
    nowPlayingTrack,
    streamError,
    volume,
    position,
    duration,
    playStation,
    stopPlayback,
    setVolume,
    seekTo,
    handlePrimaryControl,
    audioServiceRef,
  };

  return (
    <AudioContext.Provider value={value}>{children}</AudioContext.Provider>
  );
}

export function useAudio() {
  const context = useContext(AudioContext);
  if (!context) {
    throw new Error('useAudio must be used within an AudioProvider');
  }
  return context;
}
