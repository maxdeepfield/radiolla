import React, { useState, useEffect, useMemo, useRef } from 'react';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  RobotoCondensed_400Regular,
  RobotoCondensed_500Medium,
  RobotoCondensed_700Bold,
} from '@expo-google-fonts/roboto-condensed';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
  Image,
} from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { SettingsProvider, useSettings } from './context/SettingsContext';
import { StationsProvider, useStations } from './context/StationsContext';
import { AudioProvider, useAudio } from './context/AudioContext';
import type { Station } from './context/StationsContext';
import { listenForAndroidAudio } from '../services/androidAudioOpen';
import {
  LocalAudioFile,
  pickLocalAudioFiles,
} from '../services/localAudioFiles';

import {
  Header,
  SearchBar,
  StationCard,
  PlayerBar,
  Menu,
  AddStationModal,
  AboutModal,
  ErrorModal,
  ImportExportModal,
  SettingsModal,
} from './components';

function AppContent() {
  const { styles, statusBarStyle } = useSettings();
  const safeAreaInsets = useSafeAreaInsets();
  const topInset = Platform.OS === 'web' ? 0 : safeAreaInsets.top;
  const bottomInset = Platform.OS === 'web' ? 0 : safeAreaInsets.bottom;
  const {
    stations,
    addStation,
    addAudioFiles,
    updateStation,
    removeStation,
    reorderStations,
    clearStations,
    toggleFavorite,
    isLoaded,
  } = useStations();
  const {
    currentStation,
    playbackState,
    playStation,
    stopPlayback,
    handlePrimaryControl,
  } = useAudio();

  // UI State
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [contextStationId, setContextStationId] = useState<string | null>(null);

  // Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingStation, setEditingStation] = useState<Station | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [aboutVisible, setAboutVisible] = useState(false);
  const [unexpectedError, setUnexpectedError] = useState<string | null>(null);

  // Drag and drop state
  const [draggedStationId, setDraggedStationId] = useState<string | null>(null);
  const [draggedOverStationId, setDraggedOverStationId] = useState<
    string | null
  >(null);
  const draggedOverStationIdRef = useRef<string | null>(null);

  const filteredStations = useMemo(() => {
    let result = stations;

    // Filter by favorites
    if (showFavoritesOnly) {
      result = result.filter(s => s.favorite);
    }

    // Filter by text (search both name and URL)
    if (filterText.trim()) {
      const lower = filterText.toLowerCase();
      result = result.filter(
        s =>
          s.name.toLowerCase().includes(lower) ||
          s.url.toLowerCase().includes(lower)
      );
    }

    return result;
  }, [stations, filterText, showFavoritesOnly]);

  // Global error handler
  useEffect(() => {
    // Helper to check if error should be ignored (play interrupted by pause)
    const shouldIgnoreError = (message: string | undefined): boolean => {
      if (!message) return false;
      return (
        message.includes('interrupted') ||
        message.includes('AbortError') ||
        message.includes('pause()')
      );
    };

    try {
      const globalErrorUtils = (globalThis as any).ErrorUtils;
      let previousHandler: ((error: Error, isFatal?: boolean) => void) | null =
        null;
      if (
        globalErrorUtils &&
        typeof globalErrorUtils.getGlobalHandler === 'function' &&
        typeof globalErrorUtils.setGlobalHandler === 'function'
      ) {
        previousHandler = globalErrorUtils.getGlobalHandler();
        globalErrorUtils.setGlobalHandler((error: Error, isFatal?: boolean) => {
          if (!shouldIgnoreError(error?.message)) {
            setUnexpectedError(error?.message ?? 'Something went wrong.');
          }
          if (previousHandler) previousHandler(error, isFatal);
        });
      }

      const handleWindowError = (event: any) => {
        const message = event?.error?.message ?? event?.message;
        if (!shouldIgnoreError(message)) {
          setUnexpectedError(message ?? 'Something went wrong.');
        }
      };
      const handleRejection = (event: any) => {
        const reason = event?.reason?.message ?? String(event?.reason ?? '');
        if (!shouldIgnoreError(reason)) {
          setUnexpectedError(reason || 'Something went wrong.');
        }
      };
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('error', handleWindowError);
        window.addEventListener('unhandledrejection', handleRejection);
      }

      return () => {
        try {
          if (
            globalErrorUtils &&
            typeof globalErrorUtils.setGlobalHandler === 'function' &&
            previousHandler
          ) {
            globalErrorUtils.setGlobalHandler(previousHandler);
          }
          if (typeof window !== 'undefined' && window.removeEventListener) {
            window.removeEventListener('error', handleWindowError);
            window.removeEventListener('unhandledrejection', handleRejection);
          }
        } catch {
          // Ignore cleanup errors
        }
      };
    } catch (e) {
      console.warn('Error handler setup failed:', e);
    }
  }, []);

  // Drag and drop handlers
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!draggedStationId) return;
      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      for (const el of elements) {
        const stationId = (el as any).dataset?.stationId;
        if (stationId) {
          draggedOverStationIdRef.current = stationId;
          setDraggedOverStationId(stationId);
          break;
        }
      }
    };

    const handleMouseUp = () => {
      if (draggedStationId) handleStationDragEnd();
    };

    if (Platform.OS === 'web') {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      return () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [draggedStationId, stations]);

  // Menu handlers
  const toggleMenu = () => setMenuOpen(prev => !prev);
  const closeMenu = () => setMenuOpen(false);

  // Search handlers
  const handleSearchToggle = () => {
    setShowSearch(prev => !prev);
    if (showSearch) {
      setFilterText('');
      setShowFavoritesOnly(false);
    }
  };

  const handleSearchClose = () => {
    setFilterText('');
    setShowFavoritesOnly(false);
    setShowSearch(false);
  };

  // Station handlers
  const handleStationPress = (station: Station) => {
    setContextStationId(null);
    if (currentStation?.id === station.id && playbackState !== 'idle') {
      handlePrimaryControl();
    } else {
      playStation(station);
    }
  };

  const handleStationLongPress = (station: Station) => {
    if (Platform.OS === 'web') {
      draggedOverStationIdRef.current = null;
      setDraggedStationId(station.id);
      setContextStationId(null);
    } else {
      setContextStationId(station.id);
    }
  };

  const handleStationDragEnd = () => {
    const targetStationId = draggedOverStationIdRef.current;
    if (draggedStationId && targetStationId) {
      const fromIndex = stations.findIndex(s => s.id === draggedStationId);
      const toIndex = stations.findIndex(s => s.id === targetStationId);
      if (fromIndex !== toIndex) {
        reorderStations(fromIndex, toIndex);
      }
    }
    draggedOverStationIdRef.current = null;
    setDraggedStationId(null);
    setDraggedOverStationId(null);
  };

  const handleRemoveStation = async (id: string) => {
    await removeStation(id);
    if (currentStation?.id === id) await stopPlayback();
    setContextStationId(null);
  };

  const handleToggleFavorite = async (id: string) => {
    await toggleFavorite(id);
  };

  const handleMoveUp = (id: string) => {
    const index = stations.findIndex(s => s.id === id);
    if (index > 0) {
      reorderStations(index, index - 1);
    }
  };

  const handleMoveDown = (id: string) => {
    const index = stations.findIndex(s => s.id === id);
    if (index !== -1 && index < stations.length - 1) {
      reorderStations(index, index + 1);
    }
  };

  // Modal handlers
  const openAddModal = () => {
    setEditingStation(null);
    closeMenu();
    setShowAddModal(true);
  };

  const openEditModal = (station: Station) => {
    setEditingStation(station);
    setContextStationId(null);
    setShowAddModal(true);
  };

  const handleSaveStation = async (name: string, url: string) => {
    if (editingStation) {
      await updateStation({ ...editingStation, name, url });
    } else {
      await addStation(name, url);
    }
    setShowAddModal(false);
    setEditingStation(null);
  };

  const openImportModal = () => {
    closeMenu();
    setShowImportModal(true);
  };

  const addFilesToLibrary = async (
    files: LocalAudioFile[],
    playFirst: boolean = false
  ) => {
    const selected = await addAudioFiles(files);
    if (playFirst && selected[0]) {
      await playStation(selected[0]);
    }
  };
  const addFilesRef = useRef(addFilesToLibrary);
  useEffect(() => {
    addFilesRef.current = addFilesToLibrary;
  });

  useEffect(() => {
    if (!isLoaded) return;
    return listenForAndroidAudio(
      file => addFilesRef.current([file], true),
      setUnexpectedError
    );
  }, [isLoaded]);

  const openAudioFiles = async () => {
    closeMenu();
    try {
      const files = await pickLocalAudioFiles();
      await addFilesToLibrary(files);
    } catch (error) {
      setUnexpectedError(
        error instanceof Error ? error.message : 'Unable to add audio files.'
      );
    }
  };

  useEffect(() => {
    if (!isLoaded || Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }
    const ipc = (window as any).ipcRenderer;
    if (!ipc?.on) return;

    const receiveFiles = (_event: unknown, payload: unknown) => {
      if (!Array.isArray(payload)) return;
      const files = payload.filter(
        (file): file is LocalAudioFile =>
          !!file &&
          typeof file === 'object' &&
          typeof file.name === 'string' &&
          typeof file.url === 'string'
      );
      addFilesToLibrary(files, true).catch(error => {
        setUnexpectedError(
          error instanceof Error ? error.message : 'Unable to open audio file.'
        );
      });
    };

    ipc.on('open-audio-files', receiveFiles);
    ipc.invoke?.('consume-pending-audio-files').then((payload: unknown) => {
      receiveFiles(undefined, payload);
    });
    return () => ipc.removeListener?.('open-audio-files', receiveFiles);
  }, [isLoaded]);

  const openSettingsModal = () => {
    closeMenu();
    setShowSettingsModal(true);
  };

  const openAbout = () => {
    closeMenu();
    setAboutVisible(true);
  };

  const handleClearStations = async () => {
    await stopPlayback();
    setFilterText('');
    setShowFavoritesOnly(false);
    await clearStations();
  };

  return (
    <View style={styles.container}>
      <StatusBar style={statusBarStyle} />

      <View style={styles.webWrapper}>
        <View style={styles.appFrame}>
          <Header
            onMenuPress={toggleMenu}
            onSearchPress={handleSearchToggle}
            topInset={topInset}
          />

          {showSearch && (
            <SearchBar
              value={filterText}
              onChangeText={setFilterText}
              onClose={handleSearchClose}
              showFavoritesOnly={showFavoritesOnly}
              onToggleFavorites={() => setShowFavoritesOnly(prev => !prev)}
            />
          )}

          <Menu
            visible={menuOpen}
            onClose={closeMenu}
            onAddStation={openAddModal}
            onAddAudioFiles={openAudioFiles}
            onImportExport={openImportModal}
            onSettings={openSettingsModal}
            onAbout={openAbout}
          />

          <KeyboardAvoidingView
            style={styles.inner}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView
              style={styles.list}
              contentContainerStyle={[
                styles.listContent,
                { paddingBottom: bottomInset + 16 },
              ]}
              showsVerticalScrollIndicator={false}
              scrollEnabled={!draggedStationId}
            >
              {filteredStations.map(station => {
                const active =
                  currentStation?.id === station.id &&
                  (playbackState === 'playing' ||
                    playbackState === 'loading' ||
                    playbackState === 'paused');
                const playing = active;
                const highlighted = active;

                return (
                  <StationCard
                    key={station.id}
                    station={station}
                    isPlaying={playing}
                    isHighlighted={highlighted}
                    isDragging={draggedStationId === station.id}
                    isDraggedOver={draggedOverStationId === station.id}
                    showActions={contextStationId === station.id}
                    onPress={() => handleStationPress(station)}
                    onLongPress={() => handleStationLongPress(station)}
                    onMenuPress={() =>
                      setContextStationId(prev =>
                        prev === station.id ? null : station.id
                      )
                    }
                    onEdit={() => openEditModal(station)}
                    onRemove={() => handleRemoveStation(station.id)}
                    onMoveUp={() => handleMoveUp(station.id)}
                    onMoveDown={() => handleMoveDown(station.id)}
                    onCloseMenu={() => setContextStationId(null)}
                    onToggleFavorite={() => handleToggleFavorite(station.id)}
                  />
                );
              })}
            </ScrollView>
          </KeyboardAvoidingView>

          <PlayerBar bottomInset={bottomInset} />
        </View>
      </View>

      <AddStationModal
        visible={showAddModal}
        editingStation={editingStation}
        onClose={() => {
          setShowAddModal(false);
          setEditingStation(null);
        }}
        onSave={handleSaveStation}
      />

      <AboutModal
        visible={aboutVisible}
        onClose={() => setAboutVisible(false)}
      />

      <ErrorModal
        visible={!!unexpectedError}
        message={unexpectedError}
        onDismiss={() => setUnexpectedError(null)}
      />

      <ImportExportModal
        visible={showImportModal}
        onClose={() => setShowImportModal(false)}
        onClearStations={handleClearStations}
      />

      <SettingsModal
        visible={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
      />
    </View>
  );
}

function AppWithAudio() {
  const { stations } = useStations();

  return (
    <AudioProvider stations={stations}>
      <AppContent />
    </AudioProvider>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    RobotoCondensed_400Regular,
    RobotoCondensed_500Medium,
    RobotoCondensed_700Bold,
  });

  if (!fontsLoaded) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#0f1220',
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Image
          source={require('../assets/icon.png')}
          style={{ width: 128, height: 128, opacity: 0.8 }}
          resizeMode="contain"
        />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <StationsProvider>
          <AppWithAudio />
        </StationsProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
