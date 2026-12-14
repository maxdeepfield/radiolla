import type { Station } from '../client/context/StationsContext';

function playlistEntry(url: string, title?: string): Station {
  const isStream = /^https?:\/\//i.test(url);
  const fileName = url.split(/[\\/]/).pop();
  return {
    id: Date.now().toString() + Math.random().toString(36).slice(2, 11),
    name: title || (isStream ? 'Unknown Station' : fileName || 'Audio file'),
    url,
    type: isStream ? 'stream' : 'file',
  };
}

export const parsePlaylist = (content: string): Station[] => {
  const lines = content.split(/\r?\n/);
  const stations: Station[] = [];
  let currentName: string | undefined;

  // Simple heuristic to detect PLS
  if (content.toLowerCase().includes('[playlist]')) {
    return parsePLS(lines);
  }

  // Default to M3U parsing
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      // Format: #EXTINF:duration,Station Name
      const commaIndex = line.indexOf(',');
      if (commaIndex !== -1) {
        currentName = line.substring(commaIndex + 1).trim();
      }
    } else if (!line.startsWith('#')) {
      stations.push(playlistEntry(line, currentName));
      currentName = undefined;
    }
  }

  return stations;
};

const parsePLS = (lines: string[]): Station[] => {
  const stations: Station[] = [];
  const entries: { [key: string]: { url?: string; title?: string } } = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const match = /^(file|title)(\d+)\s*=\s*(.*)$/i.exec(trimmed);
    if (!match) continue;
    const [, field, index, value] = match;
    const entry = (entries[index] ??= {});
    if (field.toLowerCase() === 'file') entry.url = value;
    else entry.title = value;
  }

  Object.values(entries).forEach(entry => {
    if (entry.url) {
      stations.push(playlistEntry(entry.url, entry.title));
    }
  });

  return stations;
};

export const generateM3U = (stations: Station[]): string => {
  let content = '#EXTM3U\n';
  stations.forEach(station => {
    content += `#EXTINF:-1,${station.name}\n${station.url}\n`;
  });
  return content;
};

export const generatePLS = (stations: Station[]): string => {
  let content = '[playlist]\n';
  content += `NumberOfEntries=${stations.length}\n`;
  stations.forEach((station, index) => {
    const i = index + 1;
    content += `File${i}=${station.url}\n`;
    content += `Title${i}=${station.name}\n`;
    content += `Length${i}=-1\n`;
  });
  content += 'Version=2\n';
  return content;
};
