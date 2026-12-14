import React, { useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useSettings } from '../context/SettingsContext';

type SeekBarProps = {
  position: number;
  duration: number;
  onSeek: (position: number) => void;
};

function formatTime(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = Math.floor(safeSeconds % 60);
  return `${minutes}:${remainder.toString().padStart(2, '0')}`;
}

export function SeekBar({ position, duration, onSeek }: SeekBarProps) {
  const { styles, palette } = useSettings();
  const [trackWidth, setTrackWidth] = useState(1);
  const slider = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  useEffect(() => {
    if (slider.current && !dragging.current) {
      slider.current.value = String(Math.min(position, duration));
    }
  }, [position, duration]);
  const progress =
    duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;

  const handleGesture = (event: any) => {
    if (duration <= 0) return;
    const fraction = Math.max(
      0,
      Math.min(1, event.nativeEvent.locationX / trackWidth)
    );
    onSeek(fraction * duration);
  };

  return (
    <View style={styles.seekRow}>
      <Text style={styles.seekTime}>{formatTime(position)}</Text>
      {Platform.OS === 'web' ? (
        <input
          ref={slider}
          type="range"
          min={0}
          max={duration}
          step={0.1}
          defaultValue={position}
          aria-label="Playback position"
          onPointerDown={() => {
            dragging.current = true;
          }}
          onPointerUp={event => {
            dragging.current = false;
            onSeek(Number(event.currentTarget.value));
          }}
          onPointerCancel={() => {
            dragging.current = false;
          }}
          onChange={event => {
            if (!dragging.current) onSeek(Number(event.currentTarget.value));
          }}
          style={{
            flex: 1,
            minWidth: 0,
            height: 16,
            margin: 0,
            cursor: 'pointer',
            accentColor: palette.accentStrong,
          }}
        />
      ) : (
        <View
          style={styles.seekTrack}
          onLayout={event => setTrackWidth(event.nativeEvent.layout.width || 1)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={handleGesture}
          onResponderMove={handleGesture}
          onResponderRelease={handleGesture}
          accessibilityRole="adjustable"
          accessibilityLabel="Playback position"
          accessibilityValue={{ min: 0, max: duration, now: position }}
        >
          <View
            pointerEvents="none"
            style={[styles.seekFill, { width: `${progress * 100}%` }]}
          />
          <View
            pointerEvents="none"
            style={[styles.seekThumb, { left: `${progress * 100}%` }]}
          />
        </View>
      )}
      <Text style={styles.seekTime}>{formatTime(duration)}</Text>
    </View>
  );
}
