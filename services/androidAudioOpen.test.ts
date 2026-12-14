import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listenForAndroidAudio } from './androidAudioOpen';

const audio = vi.hoisted(() => ({
  addListener: vi.fn(),
  consumePending: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('expo', () => ({ requireOptionalNativeModule: () => audio }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

describe('Open with Radiolla', () => {
  const open = vi.fn();
  const onError = vi.fn();
  const first = { name: 'First.mp3', url: 'content://media/audio/1' };
  const next = { name: 'Next.mp3', url: 'content://media/audio/2' };

  beforeEach(() => {
    vi.clearAllMocks();
    audio.addListener.mockReturnValue({ remove: audio.remove });
    audio.consumePending.mockResolvedValue(null);
  });

  it('handles the launch file and later selections without replaying an empty event', async () => {
    audio.consumePending.mockResolvedValueOnce(first);
    const unsubscribe = listenForAndroidAudio(open, onError);
    const [event, notify] = audio.addListener.mock.calls[0];
    expect(event).toBe('onOpenAudio');
    await notify();
    audio.consumePending.mockResolvedValueOnce(next);
    await notify();
    expect(open.mock.calls).toEqual([[first], [next]]);
    expect(onError).not.toHaveBeenCalled();
    unsubscribe?.();
    expect(audio.remove).toHaveBeenCalledOnce();
  });

  it('does not start playback after the playlist unmounts', async () => {
    audio.consumePending.mockResolvedValueOnce(first);
    const unsubscribe = listenForAndroidAudio(open, onError);
    unsubscribe?.();
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
  });

  it('offers the picker if the file manager did not grant access', async () => {
    const unsubscribe = listenForAndroidAudio(open, onError);
    audio.consumePending.mockRejectedValueOnce(new Error('Permission denied'));
    await audio.addListener.mock.calls[0][1]();
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining('Add audio files')
    );
    expect(open).not.toHaveBeenCalled();
    unsubscribe?.();
  });
});
