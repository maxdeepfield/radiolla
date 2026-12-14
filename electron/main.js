const path = require('path');
const fs = require('fs');
const http = require('http');
const url = require('url');
const {
  app,
  BrowserWindow,
  shell,
  Tray,
  Menu,
  ipcMain,
  dialog,
  protocol,
} = require('electron');
const {
  audioExtensions,
  createMediaLibrary,
  findAudioFile,
  mediaScheme,
} = require('./media.cjs');

const media = createMediaLibrary();
protocol.registerSchemesAsPrivileged([
  {
    scheme: mediaScheme,
    privileges: { standard: true, secure: true, stream: true },
  },
]);
let pendingAudioFiles = [];
let rendererReady = false;
let rendererOrigin;

const audioFilePayload = async candidates => {
  const files = await Promise.all(candidates.map(findAudioFile));
  return files
    .filter(Boolean)
    .map(file => ({ name: file.name, url: file.path }));
};

const openAudioPaths = async (args, cwd = process.cwd()) => {
  const candidates = args
    .filter(arg => !arg.startsWith('-'))
    .map(arg => path.resolve(cwd, arg.replace(/^"|"$/g, '')));
  const payload = await audioFilePayload(candidates);
  if (payload.length === 0) return;

  if (rendererReady && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('open-audio-files', payload);
  } else {
    pendingAudioFiles.push(...payload);
  }
};

// Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
  process.exit(); // Stop execution if we don't have the lock
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    void openAudioPaths(commandLine, workingDirectory);
    // Someone tried to run a second instance, we should focus our window.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });
}

const mimeTypes = {
  '.aac': 'audio/aac',
  '.css': 'text/css',
  '.html': 'text/html',
  '.ico': 'image/x-icon',
  '.flac': 'audio/flac',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'application/javascript',
  '.m4a': 'audio/mp4',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
};

let staticServer;
let tray;
let mainWindow;
let muteMenuItem = null;
let pendingMuteState = null;
let isPlaying = false;
const iconFileName = 'favicon.ico';
const STATIC_HOST = '127.0.0.1';
const STATIC_PORT = 19573;

// Window state persistence
const getWindowStatePath = () =>
  path.join(app.getPath('userData'), 'window-state.json');

const loadWindowState = () => {
  try {
    const data = fs.readFileSync(getWindowStatePath(), 'utf8');
    return JSON.parse(data);
  } catch {
    return null;
  }
};

const saveWindowState = win => {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  const state = {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  };
  try {
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(state));
  } catch (err) {
    console.error('Failed to save window state', err);
  }
};

const startStaticServer = rootDir =>
  new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const requestUrl = new URL(
        req.url,
        `http://${STATIC_HOST}:${STATIC_PORT}`
      );
      const { pathname = '/' } = requestUrl;
      const cleanedPath = decodeURIComponent(pathname.replace(/^\/+/, ''));
      const targetPath = path.normalize(
        path.join(rootDir, cleanedPath || 'index.html')
      );

      // Prevent path traversal outside of the web build directory.
      if (!targetPath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      let filePath = targetPath;

      try {
        const stat = fs.statSync(filePath);
        if (stat.isDirectory()) {
          filePath = path.join(filePath, 'index.html');
        }
      } catch {
        // Defer to readFile handler for 404.
      }

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        const ext = path.extname(filePath).toLowerCase();
        res.setHeader(
          'Content-Type',
          mimeTypes[ext] || 'application/octet-stream'
        );
        res.end(data);
      });
    });

    const finish = () => {
      server.off('error', handleError);
      server.off('listening', finish);
      const { port } = server.address();
      resolve({ server, url: `http://${STATIC_HOST}:${port}` });
    };

    const handleError = err => {
      if (err.code === 'EADDRINUSE') {
        // Keep a stable origin for persisted storage; fall back only if the preferred port is busy.
        server.close(() => server.listen(0, STATIC_HOST));
        return;
      }
      reject(err);
    };

    server.on('error', handleError);
    server.on('listening', finish);
    server.listen(STATIC_PORT, STATIC_HOST);
  });

const ensureStaticServer = async rootDir => {
  if (staticServer) return staticServer;
  staticServer = await startStaticServer(rootDir);
  return staticServer;
};

const stopStaticServer = () => {
  if (staticServer?.server) {
    staticServer.server.close();
    staticServer = undefined;
  }
};

const buildTrayMenu = win => {
  return Menu.buildFromTemplate([
    {
      label: 'Show',
      click: () => {
        if (!win.isDestroyed()) {
          win.show();
          win.focus();
        }
      },
    },
    {
      label: isPlaying ? '⏹ Stop' : '▶ Play',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(
            'playback-control',
            isPlaying ? 'stop' : 'play'
          );
        }
      },
    },
    {
      label: 'Mute',
      id: 'tray-mute',
      type: 'checkbox',
      checked: Boolean(pendingMuteState),
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('playback-control', 'mute');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Always on top',
      type: 'checkbox',
      checked: win.isAlwaysOnTop(),
      click: menuItem => {
        if (win.isDestroyed()) return;
        win.setAlwaysOnTop(menuItem.checked);
      },
    },
    {
      label: 'Quit',
      click: () => {
        stopStaticServer();
        app.quit();
      },
    },
  ]);
};

const updateTrayMenu = () => {
  if (!tray || !mainWindow) return;
  const menu = buildTrayMenu(mainWindow);
  tray.setContextMenu(menu);
  muteMenuItem = menu.getMenuItemById('tray-mute');
};

const createTray = win => {
  if (tray) return tray;
  const iconPath = path.join(__dirname, '..', 'assets', iconFileName);
  tray = new Tray(iconPath);
  tray.setToolTip('Radiolla');
  updateTrayMenu();
  tray.on('click', () => {
    if (!win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });
  return tray;
};

const applyMuteStateToMenu = isMuted => {
  pendingMuteState = isMuted;
  updateTrayMenu();
};

const applyPlaybackStateToMenu = playing => {
  isPlaying = playing;
  updateTrayMenu();
};

const createWindow = async () => {
  const savedState = loadWindowState();

  // Create main window but keep it hidden initially
  const win = new BrowserWindow({
    width: savedState?.width || 390,
    height: savedState?.height || 600,
    x: savedState?.x,
    y: savedState?.y,
    title: 'Radiolla',
    icon: path.join(__dirname, '..', 'assets', iconFileName),
    show: false, // Don't show until ready
    backgroundColor: '#0f1220', // Match app dark background to avoid white flash
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  mainWindow = win;
  win.webContents.on('did-start-loading', () => {
    rendererReady = false;
  });

  // Save window state on move/resize
  win.on('moved', () => saveWindowState(win));
  win.on('resized', () => saveWindowState(win));

  // Remove the default menu bar from the main window.
  win.setMenu(null);
  win.setMenuBarVisibility(false);

  win.on('minimize', event => {
    event.preventDefault();
    win.hide();
  });

  win.on('close', event => {
    // Keep the app running in tray unless quitting explicitly.
    if (!app.isQuiting) {
      event.preventDefault();
      win.hide();
    }
  });

  const loadMainContent = async () => {
    try {
      const distPath = path.join(__dirname, '..', 'dist', 'index.html');
      const fallbackPath = path.join(
        __dirname,
        '..',
        'web-build',
        'index.html'
      );
      const devUrl = process.env.EXPO_WEB_URL;

      let contentUrl;
      if (devUrl) {
        contentUrl = devUrl;
      } else if (fs.existsSync(distPath)) {
        const { url: staticUrl } = await ensureStaticServer(
          path.dirname(distPath)
        );
        contentUrl = staticUrl;
      } else if (fs.existsSync(fallbackPath)) {
        const { url: staticUrl } = await ensureStaticServer(
          path.dirname(fallbackPath)
        );
        contentUrl = staticUrl;
      } else {
        contentUrl = 'http://localhost:8082';
      }

      console.log('Loading content from:', contentUrl);
      rendererOrigin = new URL(contentUrl).origin;
      await win.loadURL(contentUrl);
    } catch (err) {
      console.error('Failed to load main content', err);
    }
  };

  await win.loadFile(path.join(__dirname, 'loading.html')).catch(err => {
    // Navigating away from the loading screen can emit ERR_ABORTED; ignore it.
    if (err?.code !== 'ERR_ABORTED') {
      throw err;
    }
  });
  if (!savedState) win.center();
  win.show();
  // Start loading the main app after the spinner has been displayed.
  loadMainContent();

  // Surface renderer console logs in the main process to help debugging blank screens.
  win.webContents.on(
    'console-message',
    (_event, level, message, line, sourceId) => {
      const levels = ['log', 'warn', 'error', 'info'];
      const tag = levels[level] || 'log';
      console.log(`[renderer:${tag}] ${message} (${sourceId}:${line})`);
    }
  );

  win.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL) => {
      console.error(
        `Renderer failed to load ${validatedURL}: ${errorDescription} (${errorCode})`
      );
    }
  );

  win.webContents.on('did-finish-load', () => {
    console.log('Renderer finished loading.');
  });

  // Uncomment to open devtools by default when debugging electron blank window issues.
  // win.webContents.openDevTools({ mode: 'detach' });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  createTray(win);
};

ipcMain.on('playback-mute-state', (_event, payload) => {
  const next = typeof payload === 'boolean' ? payload : payload?.isMuted;
  if (typeof next === 'boolean') {
    applyMuteStateToMenu(next);
  }
});

ipcMain.on('playback-state', (_event, state) => {
  // state is 'idle' | 'loading' | 'playing' | 'suspended'
  applyPlaybackStateToMenu(state === 'playing' || state === 'loading');
});

function assertAudioRenderer(event) {
  if (
    event.sender !== mainWindow?.webContents ||
    !event.senderFrame ||
    event.senderFrame !== mainWindow.webContents.mainFrame ||
    new URL(event.senderFrame.url).origin !== rendererOrigin
  ) {
    throw new Error('Only the Radiolla window can open local audio.');
  }
}

ipcMain.handle('pick-audio-files', async event => {
  assertAudioRenderer(event);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Add audio files',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Audio files',
        extensions: audioExtensions,
      },
    ],
  });
  if (result.canceled) return [];
  const files = await audioFilePayload(result.filePaths);
  if (files.length === 0)
    throw new Error('The selected audio files are unavailable.');
  return files;
});

ipcMain.handle('resolve-dropped-audio', (event, candidates) => {
  assertAudioRenderer(event);
  return audioFilePayload(candidates);
});

ipcMain.handle('prepare-local-audio', (event, candidate) => {
  assertAudioRenderer(event);
  return media.getPlaybackUrl(candidate);
});

ipcMain.handle('consume-pending-audio-files', event => {
  assertAudioRenderer(event);
  rendererReady = true;
  const payload = pendingAudioFiles;
  pendingAudioFiles = [];
  return payload;
});

const playlistPath = () => path.join(app.getPath('userData'), 'playlist.json');

ipcMain.handle('load-playlist', event => {
  assertAudioRenderer(event);
  try {
    return fs.readFileSync(playlistPath(), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
});

ipcMain.handle('save-playlist', (event, playlist) => {
  assertAudioRenderer(event);
  // Keep the previous playlist intact if the app stops during a write.
  const file = playlistPath();
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, playlist, 'utf8');
  fs.renameSync(temporary, file);
});

// Fetch ICY metadata from stream (bypasses CORS)
ipcMain.handle('fetch-stream-metadata', async (_event, streamUrl) => {
  return new Promise(resolve => {
    try {
      const parsedUrl = new URL(streamUrl);
      const isHttps = parsedUrl.protocol === 'https:';
      const httpModule = isHttps ? require('https') : require('http');

      const options = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (isHttps ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        method: 'GET',
        headers: { 'Icy-MetaData': '1' },
        timeout: 5000,
      };

      const req = httpModule.request(options, res => {
        const metaInt = parseInt(res.headers['icy-metaint'], 10);
        if (!metaInt) {
          res.destroy();
          return resolve(null);
        }

        let bytesRead = 0;
        const chunks = [];

        res.on('data', chunk => {
          chunks.push(chunk);
          bytesRead += chunk.length;
          if (bytesRead > metaInt + 4096) {
            res.destroy();
          }
        });

        res.on('close', () => {
          try {
            const allBytes = Buffer.concat(chunks);
            if (allBytes.length <= metaInt) return resolve(null);

            const metaLength = allBytes[metaInt] * 16;
            if (metaLength === 0) return resolve(null);

            const metaStr = allBytes
              .slice(metaInt + 1, metaInt + 1 + metaLength)
              .toString('utf8')
              .replace(/\0+$/, '');
            const match = metaStr.match(/StreamTitle='([^']*)'/);
            resolve(match ? match[1] : null);
          } catch {
            resolve(null);
          }
        });
      });

      req.on('error', () => resolve(null));
      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.end();
    } catch {
      resolve(null);
    }
  });
});

app.whenReady().then(async () => {
  protocol.handle(mediaScheme, media.handleRequest);
  await openAudioPaths(process.argv);
  createWindow().catch(err => {
    // Log startup failures instead of crashing silently.
    console.error('Failed to create window', err);
  });
});

app.on('window-all-closed', () => {
  stopStaticServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow().catch(err =>
      console.error('Failed to recreate window', err)
    );
  }
});

app.on('before-quit', () => {
  app.isQuiting = true;
  stopStaticServer();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});
