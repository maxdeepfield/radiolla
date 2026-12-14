import React, {
  createContext,
  useContext,
  useRef,
  useState,
  useEffect,
  ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDesktopAudioFiles } from '../../services/localAudioFiles';

export type Station = {
  id: string;
  name: string;
  url: string;
  type?: 'stream' | 'file';
  favorite?: boolean;
};

export type PlaylistPosition = {
  stationId: string;
  side: 'before' | 'after';
};

const STORAGE_KEY = 'Radiolla:stations';

type StationsContextType = {
  stations: Station[];
  addStation: (name: string, url: string) => Promise<Station>;
  addAudioFiles: (
    files: Array<{ name: string; url: string }>,
    position?: PlaylistPosition
  ) => Promise<Station[]>;
  updateStation: (station: Station) => Promise<void>;
  removeStation: (id: string) => Promise<void>;
  reorderStations: (fromIndex: number, toIndex: number) => Promise<void>;
  clearStations: () => Promise<void>;
  importStations: (newStations: Station[]) => Promise<void>;
  toggleFavorite: (id: string) => Promise<void>;
  isLoaded: boolean;
};

const StationsContext = createContext<StationsContextType | null>(null);

export function StationsProvider({ children }: { children: ReactNode }) {
  const [stations, setStations] = useState<Station[]>([]);
  // File opens can arrive between renders. Use the latest playlist for each edit.
  const stationsRef = useRef<Station[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const loadStations = async () => {
      try {
        const desktop = getDesktopAudioFiles();
        const desktopPlaylist = await desktop?.loadPlaylist();
        const stored =
          desktopPlaylist ?? (await AsyncStorage.getItem(STORAGE_KEY));
        if (stored) {
          const playlist: unknown = JSON.parse(stored);
          if (Array.isArray(playlist)) {
            stationsRef.current = playlist;
            setStations(playlist);
            if (desktop && desktopPlaylist == null) {
              await desktop.savePlaylist(stored);
            }
          }
        }
      } catch {
        // ignore load errors
      } finally {
        setIsLoaded(true);
      }
    };
    loadStations();
  }, []);

  const persistStations = async (next: Station[]) => {
    stationsRef.current = next;
    setStations(next);
    try {
      const serialized = JSON.stringify(next);
      const desktop = getDesktopAudioFiles();
      if (desktop) await desktop.savePlaylist(serialized);
      else await AsyncStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // ignore persistence errors
    }
  };

  const addStation = async (name: string, url: string): Promise<Station> => {
    const newStation: Station = {
      id: Date.now().toString(),
      name: name.trim(),
      url: url.trim(),
      type: 'stream',
      favorite: false,
    };
    const next = [...stationsRef.current, newStation];
    await persistStations(next);
    return newStation;
  };

  const addAudioFiles = async (
    files: Array<{ name: string; url: string }>,
    position?: PlaylistPosition
  ): Promise<Station[]> => {
    const current = stationsRef.current;
    const existingFiles = new Map(
      current
        .filter(station => station.type === 'file')
        .map(station => [station.url, station])
    );
    const added: Station[] = [];
    const selected = new Set<Station>();
    const timestamp = Date.now();
    for (const file of files) {
      const name = file.name.trim();
      const url = file.url.trim();
      if (!name || !url) continue;

      let station = existingFiles.get(url);
      if (!station) {
        station = {
          id: `${timestamp}-${added.length}-${Math.random().toString(36).slice(2, 8)}`,
          name,
          url,
          type: 'file',
          favorite: false,
        };
        added.push(station);
        existingFiles.set(url, station);
      }
      selected.add(station);
    }

    const anchorIndex = position
      ? current.findIndex(station => station.id === position.stationId)
      : -1;
    if (position && anchorIndex >= 0 && selected.size > 0) {
      const slot = anchorIndex + (position.side === 'after' ? 1 : 0);
      // Split before removing moved files so even a dropped anchor keeps its slot.
      await persistStations([
        ...current.slice(0, slot).filter(station => !selected.has(station)),
        ...selected,
        ...current.slice(slot).filter(station => !selected.has(station)),
      ]);
    } else if (added.length > 0) {
      await persistStations([...current, ...added]);
    }
    return [...selected];
  };

  const updateStation = async (updated: Station) => {
    const next = stationsRef.current.map(s =>
      s.id === updated.id ? updated : s
    );
    await persistStations(next);
  };

  const removeStation = async (id: string) => {
    const next = stationsRef.current.filter(s => s.id !== id);
    await persistStations(next);
  };

  const reorderStations = async (fromIndex: number, toIndex: number) => {
    const current = stationsRef.current;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= current.length ||
      toIndex >= current.length
    ) {
      return;
    }
    const newStations = [...current];
    const [movedStation] = newStations.splice(fromIndex, 1);
    newStations.splice(toIndex, 0, movedStation);
    await persistStations(newStations);
  };

  const clearStations = async () => {
    await persistStations([]);
  };

  const importStations = async (newStations: Station[]) => {
    const updated = [...stationsRef.current, ...newStations];
    await persistStations(updated);
  };

  const toggleFavorite = async (id: string) => {
    const next = stationsRef.current.map(s =>
      s.id === id ? { ...s, favorite: !s.favorite } : s
    );
    await persistStations(next);
  };

  const value: StationsContextType = {
    stations,
    addStation,
    addAudioFiles,
    updateStation,
    removeStation,
    reorderStations,
    clearStations,
    importStations,
    toggleFavorite,
    isLoaded,
  };

  return (
    <StationsContext.Provider value={value}>
      {children}
    </StationsContext.Provider>
  );
}

export function useStations() {
  const context = useContext(StationsContext);
  if (!context) {
    throw new Error('useStations must be used within a StationsProvider');
  }
  return context;
}
