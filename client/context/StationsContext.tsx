import React, {
  createContext,
  useContext,
  useRef,
  useState,
  useEffect,
  ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Station = {
  id: string;
  name: string;
  url: string;
  type?: 'stream' | 'file';
  favorite?: boolean;
};

const STORAGE_KEY = 'Radiolla:stations';

type StationsContextType = {
  stations: Station[];
  addStation: (name: string, url: string) => Promise<Station>;
  addAudioFiles: (
    files: Array<{ name: string; url: string }>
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
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) {
          const playlist: unknown = JSON.parse(stored);
          if (Array.isArray(playlist)) {
            stationsRef.current = playlist;
            setStations(playlist);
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
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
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
    const next = [...stations, newStation];
    await persistStations(next);
    return newStation;
  };

  const addAudioFiles = async (
    files: Array<{ name: string; url: string }>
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

    if (added.length > 0) {
      await persistStations([...current, ...added]);
    }
    return [...selected];
  };

  const updateStation = async (updated: Station) => {
    const next = stations.map(s => (s.id === updated.id ? updated : s));
    await persistStations(next);
  };

  const removeStation = async (id: string) => {
    const next = stations.filter(s => s.id !== id);
    await persistStations(next);
  };

  const reorderStations = async (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= stations.length ||
      toIndex >= stations.length
    ) {
      return;
    }
    const newStations = [...stations];
    const [movedStation] = newStations.splice(fromIndex, 1);
    newStations.splice(toIndex, 0, movedStation);
    await persistStations(newStations);
  };

  const clearStations = async () => {
    await persistStations([]);
  };

  const importStations = async (newStations: Station[]) => {
    const updated = [...stations, ...newStations];
    await persistStations(updated);
  };

  const toggleFavorite = async (id: string) => {
    const next = stations.map(s =>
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
