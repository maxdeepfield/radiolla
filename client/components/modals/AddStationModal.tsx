import React, { useState, useEffect } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity } from 'react-native';
import { useSettings } from '../../context/SettingsContext';
import type { Station } from '../../context/StationsContext';

type AddStationModalProps = {
  visible: boolean;
  editingStation: Station | null;
  onClose: () => void;
  onSave: (name: string, url: string) => void;
  onAddAudioFiles: () => void;
};

export function AddStationModal({
  visible,
  editingStation,
  onClose,
  onSave,
  onAddAudioFiles,
}: AddStationModalProps) {
  const { styles } = useSettings();
  const [nameInput, setNameInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const isAudioFile = editingStation?.type === 'file';

  useEffect(() => {
    if (visible) {
      if (editingStation) {
        setNameInput(editingStation.name);
        setUrlInput(editingStation.url);
      } else {
        setNameInput('');
        setUrlInput('');
      }
      setFormError(null);
    }
  }, [visible, editingStation]);

  const handleSave = () => {
    setFormError(null);
    if (!nameInput.trim() || !urlInput.trim()) {
      setFormError(
        isAudioFile
          ? 'Name and audio file path are required.'
          : 'Name and stream URL are required.'
      );
      return;
    }
    if (!isAudioFile && !/^https?:\/\//i.test(urlInput.trim())) {
      setFormError('Stream URL should start with http or https.');
      return;
    }
    onSave(nameInput.trim(), urlInput.trim());
  };

  const handleClose = () => {
    setNameInput('');
    setUrlInput('');
    setFormError(null);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>
            {isAudioFile
              ? 'Edit audio file'
              : editingStation
                ? 'Edit station'
                : 'Add to playlist'}
          </Text>
          <TextInput
            placeholder={isAudioFile ? 'Track name' : 'Station name'}
            value={nameInput}
            onChangeText={setNameInput}
            style={styles.input}
            placeholderTextColor="#94a3b8"
          />
          <TextInput
            placeholder={isAudioFile ? 'Audio file path' : 'Stream URL'}
            value={urlInput}
            onChangeText={setUrlInput}
            style={styles.input}
            autoCapitalize="none"
            placeholderTextColor="#94a3b8"
          />
          {formError && <Text style={styles.error}>{formError}</Text>}
          <View style={styles.modalActions}>
            <TouchableOpacity
              style={[styles.button, styles.secondaryButton]}
              onPress={handleClose}
            >
              <Text style={styles.buttonLabel}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.primaryButton]}
              onPress={handleSave}
            >
              <Text style={styles.buttonLabel}>
                {editingStation ? 'Update' : 'Add station'}
              </Text>
            </TouchableOpacity>
          </View>
          {!editingStation && (
            <TouchableOpacity
              style={[styles.button, styles.secondaryButton, { marginTop: 8 }]}
              onPress={onAddAudioFiles}
            >
              <Text style={styles.buttonLabel}>Choose audio files…</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}
