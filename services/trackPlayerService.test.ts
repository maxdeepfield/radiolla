import { beforeEach, describe, expect, it, vi } from 'vitest';

const player = vi.hoisted(() => ({
  addEventListener: vi.fn(),
  setupPlayer: vi.fn().mockResolvedValue(undefined),
  setRepeatMode: vi.fn(),
  updateOptions: vi.fn().mockResolvedValue(undefined),
  getPlaybackState: vi.fn(),
  load: vi.fn(),
  stop: vi.fn(),
  reset: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('react-native-track-player', () => {
  const names = new Proxy({}, { get: (_, key) => key });
  return {
    default: player,
    Capability: names,
    Event: names,
    State: names,
    RepeatMode: names,
  };
});

async function emit(event: string, payload?: unknown) {
  const handlers = player.addEventListener.mock.calls.filter(
    ([name]) => name === event
  );
  expect(handlers).toHaveLength(1);
  await handlers[0][1](payload);
}

describe('Android notification controls', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    player.getPlaybackState.mockResolvedValue({ state: 'Stopped' });
  });

  it('keeps both skips and swaps Stop and Play as playback changes', async () => {
    const { setupTrackPlayer } = await import('./trackPlayerService');
    await setupTrackPlayer();
    const expectButtons = (middle: string) => {
      expect(player.updateOptions).toHaveBeenLastCalledWith(
        expect.objectContaining({
          notificationCapabilities: ['SkipToPrevious', middle, 'SkipToNext'],
        })
      );
    };
    expectButtons('Play');
    for (const state of ['Loading', 'Buffering', 'Ready', 'Playing']) {
      await emit('PlaybackState', { state });
      expectButtons('Stop');
    }
    expect(player.updateOptions).toHaveBeenCalledTimes(2);
    for (const state of ['Stopped', 'Paused', 'Ended', 'Error']) {
      await emit('PlaybackState', { state });
      expectButtons('Play');
      await emit('PlaybackState', { state: 'Playing' });
      expectButtons('Stop');
    }
  });

  it('routes each button once through the app when it owns the playlist', async () => {
    const { PlaybackService, setRemoteHandlers } =
      await import('./trackPlayerService');
    const handlers = {
      onNext: vi.fn(),
      onPrevious: vi.fn(),
      onPlay: vi.fn(),
      onStop: vi.fn(),
    };
    setRemoteHandlers(handlers);
    await PlaybackService();
    await PlaybackService();
    await emit('RemoteNext');
    await emit('RemotePrevious');
    await emit('RemoteStop');
    await emit('RemotePlay');
    for (const handler of Object.values(handlers)) {
      expect(handler).toHaveBeenCalledTimes(1);
    }
    expect(player.stop).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
    expect(player.reset).not.toHaveBeenCalled();
  });

  it('stops without clearing the queue and supports the combined media key', async () => {
    const { PlaybackService } = await import('./trackPlayerService');
    await PlaybackService();
    player.getPlaybackState.mockResolvedValueOnce({ state: 'Playing' });
    await emit('RemotePlayPause');
    await emit('RemotePlayPause');
    await emit('RemotePause');
    expect(player.stop).toHaveBeenCalledTimes(2);
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(player.pause).not.toHaveBeenCalled();
    expect(player.reset).not.toHaveBeenCalled();
  });

  it('keeps the notification alive across a station change and restart', async () => {
    const { playStream, stopStream } = await import('./trackPlayerService');
    await playStream('https://radio.test/a', 'A');
    await playStream('https://radio.test/b', 'B');
    await stopStream();
    await playStream('https://radio.test/b', 'B');
    expect(player.load.mock.calls.map(([track]) => track.title)).toEqual([
      'A',
      'B',
      'B',
    ]);
    expect(player.stop).toHaveBeenCalledTimes(1);
    expect(player.play).toHaveBeenCalledTimes(3);
    expect(player.reset).not.toHaveBeenCalled();
  });
});
