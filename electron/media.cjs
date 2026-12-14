const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { fileURLToPath } = require('node:url');

const audioTypes = {
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};
const mediaScheme = 'radiolla-media';

async function findAudioFile(filePath) {
  if (typeof filePath !== 'string') return null;
  try {
    const candidate = /^file:/i.test(filePath)
      ? fileURLToPath(filePath)
      : filePath;
    if (!path.isAbsolute(candidate)) return null;
    const extension = path.extname(candidate).toLowerCase();
    const contentType = audioTypes[extension];
    if (!contentType) return null;
    const resolved = await fs.realpath(candidate);
    // Keep an audio-looking link from granting access to a non-audio target.
    if (!audioTypes[path.extname(resolved).toLowerCase()]) return null;
    const stat = await fs.stat(resolved);
    if (!stat.isFile() || !stat.size) return null;
    return { path: resolved, name: path.basename(candidate), contentType };
  } catch {
    return null;
  }
}

function createMediaLibrary() {
  const files = new Map();

  async function getPlaybackUrl(candidate) {
    const file = await findAudioFile(candidate);
    if (!file) return null;
    const token = randomUUID();
    files.set(token, file);
    if (files.size > 64) files.delete(files.keys().next().value);
    return `${mediaScheme}://audio/${token}`;
  }

  async function handleRequest(request) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      });
    }

    const url = new URL(request.url);
    const file = url.host === 'audio' && files.get(url.pathname.slice(1));
    if (!file) return new Response(null, { status: 404 });

    let handle;
    try {
      // Recheck the target in case the original file has been moved or replaced.
      if ((await fs.realpath(file.path)) !== file.path) {
        return new Response(null, { status: 404 });
      }
      handle = await fs.open(file.path, 'r');
      const { size, isFile } = await handle.stat().then(stat => ({
        size: stat.size,
        isFile: stat.isFile(),
      }));
      if (!isFile || !size) return new Response(null, { status: 404 });

      const headers = {
        'Content-Type': file.contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      };
      const range = request.headers.get('range');
      const bounds = range
        ? getByteRange(range, size)
        : { start: 0, end: size - 1 };
      if (!bounds) {
        headers['Content-Range'] = `bytes */${size}`;
        return new Response(null, { status: 416, headers });
      }

      const { start, end } = bounds;
      headers['Content-Length'] = String(end - start + 1);
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      const status = range ? 206 : 200;
      if (request.method === 'HEAD')
        return new Response(null, { status, headers });

      const stream = handle.createReadStream({ start, end, autoClose: true });
      handle = null; // The stream owns the handle from here.
      return new Response(Readable.toWeb(stream), { status, headers });
    } catch {
      return new Response(null, { status: 404 });
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  return { getPlaybackUrl, handleRequest };
}

function getByteRange(range, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return null;
  const [, first, last] = match;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return Number.isSafeInteger(start) && start <= end ? { start, end } : null;
}

module.exports = {
  audioExtensions: Object.keys(audioTypes).map(extension => extension.slice(1)),
  createMediaLibrary,
  findAudioFile,
  mediaScheme,
};
