const { app, BrowserWindow, ipcMain, shell, nativeTheme, dialog, Notification, protocol, safeStorage, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fsSync = require('fs');
const fs = fsSync.promises;
const https = require('https');
const http = require('http');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const isDev = process.env.NODE_ENV === 'development';

function toFileUrl(filePath) {
  return pathToFileURL(filePath).toString();
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
  };
  return mimeTypes[ext] || 'application/octet-stream';
}

function sanitizeSoundFileName(soundFile) {
  if (typeof soundFile !== 'string') return null;
  const cleanFileName = path.basename(soundFile).trim();
  return cleanFileName.length > 0 ? cleanFileName : null;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function resolveSoundUrl(soundFile) {
  const safeSoundFile = sanitizeSoundFileName(soundFile);
  if (!safeSoundFile) {
    throw new Error('Nom de fichier son invalide');
  }

  if (isDev) {
    return `http://localhost:5173/sounds/${encodeURIComponent(safeSoundFile)}`;
  }

  // En production, utiliser le protocole app:// pour éviter les restrictions file://
  const appUrl = `app://sounds/${encodeURIComponent(safeSoundFile)}`;

  console.log('🔍 [ELECTRON] Résolution son:', safeSoundFile);
  console.log('🔊 [ELECTRON] appUrl:', appUrl);

  return appUrl;
}

// Enregistrer le protocole app:// comme privilégié (avant app.ready)
if (!isDev) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'app',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: false
      }
    }
  ]);
}

// Charger autoUpdater seulement en production
let autoUpdater = null;
// Version dev/beta (ex: "2.3.0-dev.4") : on ne vérifie JAMAIS automatiquement au
// démarrage -- seulement sur clic explicite du bouton (voir UpdateNotification.tsx),
// pour ne jamais changer de version dans le dos de l'utilisateur.
const isPrereleaseBuild = /^\d+\.\d+\.\d+-/.test(app.getVersion());
if (!isDev) {
  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.autoDownload = false;
  // Le CI bake `channel: dev` (ou beta) dans app-update.yml des builds expérimentaux,
  // donc sans surcharge le updater chercherait dev.yml dans la dernière release
  // STABLE (qui ne contient que latest.yml -> 404). On force le canal stable : un clic
  // manuel sur un build dev ne peut proposer que la prochaine stable, jamais un autre
  // build dev/beta. La confirmation avant téléchargement est côté renderer.
  if (isPrereleaseBuild) {
    autoUpdater.channel = 'latest';
  }
  autoUpdater.allowPrerelease = false;
  // Doit rester APRÈS `channel = ...` : ce setter force allowDowngrade à true, ce qui
  // proposerait une régression (ex: 2.4.0-dev.1 -> stable 2.3.0).
  autoUpdater.allowDowngrade = false;
  autoUpdater.autoInstallOnAppQuit = true;
}

let mainWindow;
let tray = null;
// Vrai quand on quitte pour de bon (menu « Quitter », mise à jour, arrêt de Windows) : sinon fermer la
// fenêtre la cache seulement, pour que To-DoX continue de recevoir les notifications en arrière-plan.
let isQuitting = false;

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Prévient une seule fois que la croix ne quitte plus l'application
function showTrayHintOnce() {
  const flag = path.join(app.getPath('userData'), 'tray-hint-shown');
  if (fsSync.existsSync(flag) || !Notification.isSupported()) return;
  try { fsSync.writeFileSync(flag, new Date().toISOString()); } catch { /* sans gravité */ }
  new Notification({
    title: 'To-DoX reste actif en arrière-plan',
    body: 'Vous continuez à recevoir les notifications. Pour quitter : clic droit sur l\'icône To-DoX près de l\'horloge, puis « Quitter ».',
    icon: path.join(__dirname, 'src/assets/icon.png'),
  }).show();
}

function createTray() {
  if (tray || process.platform === 'darwin') return;
  const icon = nativeImage.createFromPath(path.join(__dirname, 'src/assets/icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('To-DoX');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir To-DoX', click: showMainWindow },
    { type: 'separator' },
    { label: 'Quitter', click: () => { isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', showMainWindow);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1200,
    minHeight: 700,
    backgroundColor: '#030513', // Fond dark mode par défaut
    frame: false, // Enlève la barre de titre native
    titleBarStyle: 'hidden',
    // Évite un écran figé sur la couleur de fond (jamais rafraîchi ensuite) constaté sur
    // certains postes : la fenêtre s'affichait avant que le premier vrai rendu composité
    // n'arrive, et rien ne la redessinait après -- pattern officiellement recommandé par
    // Electron pour ce symptôme (voir 'ready-to-show' plus bas).
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      autoplayPolicy: 'no-user-gesture-required',
      // Fenêtre cachée dans la zone de notification : la synchro et les notifications doivent continuer
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js')
    },
    icon: path.join(__dirname, 'src/assets/icon.png'),
    title: 'To-DoX - Gestion de tâches intelligente'
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Arrêt ou déconnexion de Windows : ne pas bloquer la fermeture
  mainWindow.on('query-session-end', () => { isQuitting = true; });
  mainWindow.on('session-end', () => { isQuitting = true; });

  // La croix cache la fenêtre au lieu de quitter (Windows / Linux) ; « Quitter » est dans le menu de l'icône
  mainWindow.on('close', (event) => {
    if (isQuitting || !tray) return;
    event.preventDefault();
    mainWindow.hide();
    showTrayHintOnce();
  });

  // Charger l'application
  if (isDev) {
    // Vite peut refuser la connexion un court instant après son propre message "ready"
    // (ex: ré-optimisation des dépendances qui le fait redémarrer en interne juste après) --
    // observé en direct : ERR_CONNECTION_REFUSED alors que le serveur venait tout juste
    // d'annoncer être prêt. Plutôt que de fiabiliser l'attente côté script de lancement (qui
    // ne peut pas connaître cette resynchronisation interne à Vite), on réessaie ici,
    // seule source de vérité sur l'échec réel du chargement.
    const DEV_URL = 'http://localhost:5173';
    const MAX_LOAD_RETRIES = 10;
    const RETRY_DELAY_MS = 500;
    let loadAttempt = 0;

    const tryLoad = () => { mainWindow.loadURL(DEV_URL); };

    mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
      // -102 = ERR_CONNECTION_REFUSED (voir net_error_list.h côté Chromium) -- seule erreur
      // qu'on retente ; toute autre échec de chargement reste affiché tel quel.
      if (errorCode !== -102 || loadAttempt >= MAX_LOAD_RETRIES) return;
      loadAttempt++;
      console.log(`[DEV] Échec de chargement (${errorDescription}), nouvel essai ${loadAttempt}/${MAX_LOAD_RETRIES} dans ${RETRY_DELAY_MS}ms...`);
      setTimeout(tryLoad, RETRY_DELAY_MS);
    });

    tryLoad();
    // Les DevTools ne s'ouvrent plus automatiquement (bruit constant : avertissements
    // Autofill/CSP propres à Electron, sans rapport avec le code de l'app) -- toujours
    // accessibles manuellement via F12 à la demande.
  } else {
    mainWindow.loadURL('app://./index.html');
  }

  // Ouvrir les liens externes dans le navigateur
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

// Intégration Claude Desktop (serveur MCP embarqué) -- voir claude-integration.js
const claudeIntegration = require('./claude-integration');
claudeIntegration.registerClaudeIntegration(ipcMain);

// Windows : les notifications natives ne s'affichent que si l'AppUserModelID du processus est
// celui du raccourci créé par l'installateur NSIS (= build.appId de package.json). Sans cet appel,
// Windows les ignore sans erreur.
if (process.platform === 'win32') app.setAppUserModelId('com.matthmusic.todox');

// ── Liens todox://leave/:id (e-mails de demande de congé) ──
// Une seule instance : un clic sur le lien quand To-DoX tourne déjà arrive dans 'second-instance'
// (Windows passe l'URL dans la ligne de commande) au lieu d'ouvrir une deuxième fenêtre.
const DEEP_LINK_SCHEME = 'todox';
let pendingLeaveId = null;

function leaveIdFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== `${DEEP_LINK_SCHEME}:` || u.hostname !== 'leave') return null;
    const id = decodeURIComponent(u.pathname.replace(/^\/+|\/+$/g, ''));
    return /^[\w-]{1,64}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
const leaveIdFromArgv = (argv) => leaveIdFromUrl(argv.find((a) => a.startsWith(`${DEEP_LINK_SCHEME}://`)) || '');

function openLeaveFromLink(leaveId) {
  if (!leaveId) return;
  // Gardé jusqu'à ce que l'interface (connectée) le consomme, et envoyé tout de suite si elle écoute déjà
  pendingLeaveId = leaveId;
  if (mainWindow && !mainWindow.isDestroyed()) {
    showMainWindow();
    mainWindow.webContents.send('open-leave', leaveId);
  }
}

ipcMain.handle('deeplink:take-leave', () => {
  const id = pendingLeaveId;
  pendingLeaveId = null;
  return id;
});

if (!app.requestSingleInstanceLock()) {
  // Une instance tourne déjà : elle reçoit nos arguments (et le lien) via 'second-instance'
  app.quit();
  process.exit(0);
}
app.on('second-instance', (_event, argv) => {
  const leaveId = leaveIdFromArgv(argv);
  if (leaveId) openLeaveFromLink(leaveId);
  else showMainWindow();
});
// macOS : l'URL arrive par 'open-url' (y compris au lancement)
app.on('open-url', (event, url) => {
  event.preventDefault();
  openLeaveFromLink(leaveIdFromUrl(url));
});
// Lancement par le lien alors que To-DoX était fermé
pendingLeaveId = leaveIdFromArgv(process.argv);

// Gestion du cycle de vie de l'app
app.whenReady().then(() => {
  // Enregistre todox:// pour l'utilisateur courant (l'installateur le fait aussi). Pas en dev :
  // le lien lancerait electron.exe sans l'application.
  if (app.isPackaged && !app.isDefaultProtocolClient(DEEP_LINK_SCHEME)) app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);

  claudeIntegration.refreshOnStartup().catch((e) => console.warn('[claude-mcp]', e.message));
  // Enregistrer le protocole app:// pour servir les fichiers locaux
  if (!isDev) {
    protocol.handle('app', async (request) => {
      const parsedUrl = new URL(request.url);
      const hostSegment = parsedUrl.host && parsedUrl.host !== '.' ? parsedUrl.host : '';
      const pathSegment = parsedUrl.pathname.replace(/^\/+/, ''); // Supprimer leading slashes
      const relativePath = hostSegment ? `${hostSegment}/${pathSegment}` : pathSegment;
      const normalizedRelativePath = decodeURIComponent(relativePath);

      let filePath;
      // Les fichiers sons sont dans app.asar.unpacked car ils sont exclus de l'asar
      if (normalizedRelativePath.startsWith('sounds/')) {
        filePath = path.join(process.resourcesPath, 'app.asar.unpacked', 'dist', normalizedRelativePath);
      } else {
        filePath = path.join(__dirname, 'dist', normalizedRelativePath);
      }

      console.log('🌐 [PROTOCOL] app://', request.url, '→', normalizedRelativePath, '→', filePath);

      try {
        // Lire le fichier directement au lieu d'utiliser net.fetch
        const data = await fs.readFile(filePath);
        const mimeType = getMimeType(filePath);

        console.log('✅ [PROTOCOL] File loaded:', filePath, 'size:', data.length, 'type:', mimeType);

        return new Response(data, {
          headers: {
            'Content-Type': mimeType,
            'Content-Length': data.length.toString(),
          },
        });
      } catch (error) {
        console.error('❌ [PROTOCOL] Error loading file:', filePath, error);
        return new Response('File not found', { status: 404 });
      }
    });
  }

  createWindow();
  // Sans icône (échec improbable), la croix quitte comme avant
  try { createTray(); } catch (e) { console.warn('[tray]', e.message); }

  // Vérifier les mises à jour au démarrage (seulement en production, jamais sur un
  // build dev/beta -- voir commentaire sur isPrereleaseBuild plus haut).
  if (!isDev && autoUpdater && !isPrereleaseBuild) {
    setTimeout(() => {
      autoUpdater.checkForUpdates();
    }, 3000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else {
      showMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Gestion des événements de mise à jour (seulement en production)
if (autoUpdater) {
  autoUpdater.on('checking-for-update', () => {
    console.log('Vérification des mises à jour...');
  });

  autoUpdater.on('update-available', (info) => {
    console.log('Mise à jour disponible:', info.version);
    if (mainWindow) {
      mainWindow.webContents.send('update-available', {
        version: info.version,
        releaseNotes: info.releaseNotes
      });
    }
  });

  autoUpdater.on('update-not-available', () => {
    console.log('Application à jour');
    if (mainWindow) {
      mainWindow.webContents.send('update-not-available');
    }
  });

  autoUpdater.on('download-progress', (progressObj) => {
    console.log(`Téléchargement: ${Math.round(progressObj.percent)}%`);
    if (mainWindow) {
      mainWindow.webContents.send('download-progress', {
        percent: progressObj.percent,
        transferred: progressObj.transferred,
        total: progressObj.total
      });
    }
  });

  autoUpdater.on('update-downloaded', (info) => {
    console.log('Mise à jour téléchargée, redémarrage...');
    if (mainWindow) {
      mainWindow.webContents.send('update-downloaded', {
        version: info.version
      });
    }
  });

  autoUpdater.on('error', (error) => {
    console.error('Erreur lors de la mise à jour:', error);
    if (mainWindow) {
      mainWindow.webContents.send('update-error', {
        message: error.message
      });
    }
  });
}

// IPC handlers pour contrôler les mises à jour depuis le renderer
ipcMain.handle('check-for-updates', async () => {
  if (!isDev && autoUpdater) {
    try {
      const result = await autoUpdater.checkForUpdates();
      return result;
    } catch (error) {
      console.error('Erreur lors de la vérification:', error);
      return null;
    }
  }
  return null;
});

ipcMain.handle('download-update', async () => {
  if (!isDev && autoUpdater) {
    try {
      await autoUpdater.downloadUpdate();
      return true;
    } catch (error) {
      console.error('Erreur lors du téléchargement:', error);
      return false;
    }
  }
  return false;
});

ipcMain.handle('install-update', () => {
  if (!isDev && autoUpdater) {
    isQuitting = true;
    autoUpdater.quitAndInstall(false, true);
  }
});

ipcMain.handle('get-app-version', () => {
  return app.getVersion();
});

const STARTUP_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const STARTUP_REG_NAME = 'To-DoX';

function getWindowsStartupRegistryValue() {
  if (process.platform !== 'win32') return null;

  try {
    const output = execFileSync('reg.exe', ['query', STARTUP_REG_KEY, '/v', STARTUP_REG_NAME], {
      encoding: 'utf8',
      windowsHide: true
    });
    const line = output.split(/\r?\n/).find((entry) => entry.includes(STARTUP_REG_NAME) && entry.includes('REG_'));
    return line?.match(/REG_\w+\s+(.+)$/)?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

function setWindowsStartupRegistryValue(openAtLogin) {
  if (process.platform !== 'win32') return;

  if (openAtLogin) {
    execFileSync('reg.exe', [
      'add',
      STARTUP_REG_KEY,
      '/v',
      STARTUP_REG_NAME,
      '/t',
      'REG_SZ',
      '/d',
      `"${process.execPath}"`,
      '/f'
    ], { windowsHide: true });
    return;
  }

  try {
    execFileSync('reg.exe', ['delete', STARTUP_REG_KEY, '/v', STARTUP_REG_NAME, '/f'], {
      windowsHide: true
    });
  } catch {
    // La valeur peut déjà être absente.
  }
}

ipcMain.handle('get-login-item', () => {
  const loginItemSettings = app.getLoginItemSettings({ path: process.execPath });
  const registryValue = getWindowsStartupRegistryValue();

  return {
    ...loginItemSettings,
    openAtLogin: loginItemSettings.openAtLogin || Boolean(registryValue)
  };
});

ipcMain.handle('set-login-item', (_event, openAtLogin) => {
  app.setLoginItemSettings({ openAtLogin, path: process.execPath });
  setWindowsStartupRegistryValue(openAtLogin);
  return true;
});

ipcMain.handle('get-sound-url', async (_event, soundFile) => {
  try {
    const url = await resolveSoundUrl(soundFile);
    return { success: true, url };
  } catch (error) {
    console.error('❌ [ELECTRON] Erreur résolution son:', error);
    return { success: false, error: error.message };
  }
});

// Handlers pour le système de thèmes
ipcMain.handle('set-native-theme', (event, source) => {
  // source = 'light' | 'dark' | 'system'
  nativeTheme.themeSource = source;
  return nativeTheme.shouldUseDarkColors;
});

ipcMain.handle('get-system-theme', () => {
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
});

// Écouter les changements du thème système et notifier le renderer
nativeTheme.on('updated', () => {
  if (mainWindow) {
    mainWindow.webContents.send('system-theme-changed', {
      shouldUseDarkColors: nativeTheme.shouldUseDarkColors
    });
  }
});

// Handler pour ouvrir des dossiers locaux
ipcMain.handle('open-folder', async (event, folderPath) => {
  try {
    await shell.openPath(folderPath);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Contrôles de la fenêtre personnalisée
ipcMain.handle('window-minimize', () => {
  if (mainWindow) {
    mainWindow.minimize();
  }
});

ipcMain.handle('window-maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return mainWindow.isMaximized();
  }
  return false;
});

ipcMain.handle('window-close', () => {
  if (mainWindow) {
    mainWindow.close();
  }
});

ipcMain.handle('window-is-maximized', () => {
  return mainWindow ? mainWindow.isMaximized() : false;
});

// Handler pour ouvrir une URL externe (PDF blob)
ipcMain.handle('open-external-url', async (_event, url) => {
  try {
    await shell.openExternal(url);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Handler pour imprimer du HTML directement
ipcMain.handle('print-html', async (_event, htmlContent) => {
  let printWindow = null;
  try {
    printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true
      }
    });

    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`);

    await new Promise(resolve => {
      printWindow.webContents.on('did-finish-load', resolve);
    });

    // Ouvrir la boîte de dialogue d'impression Windows
    printWindow.webContents.print({
      silent: false,
      printBackground: true,
      deviceName: ''
    }, (success, errorType) => {
      if (!success) {
        console.error('Erreur d\'impression:', errorType);
      }
      printWindow.close();
    });

    return { success: true };
  } catch (error) {
    console.error('Erreur lors de l\'impression:', error);
    if (printWindow && !printWindow.isDestroyed()) {
      printWindow.close();
    }
    return { success: false, error: error.message };
  }
});

// Gestion du stockage de fichiers
const os = require('os');

// Obtenir le chemin de stockage par défaut (Z:\F - UTILITAIRES\TODOX)
function getDefaultOneDrivePath() {
  // Chemin du serveur partagé
  return 'Z:\\F - UTILITAIRES\\TODOX';
}

// Créer le dossier s'il n'existe pas
async function ensureDirectory(dirPath) {
  try {
    await fs.mkdir(dirPath, { recursive: true });
    return true;
  } catch (error) {
    console.error('Erreur lors de la création du dossier:', error);
    return false;
  }
}

function sanitizeDroppedMailFileName(fileName) {
  if (typeof fileName !== 'string') return null;

  const withoutPath = path.basename(fileName).trim();
  if (!withoutPath) return null;

  const cleaned = withoutPath
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;

  const withExtension = cleaned.toLowerCase().endsWith('.msg') ? cleaned : `${cleaned}.msg`;
  return withExtension.length > 180 ? withExtension.slice(0, 180) : withExtension;
}

async function buildUniqueMailPath(mailDir, fileName) {
  const parsed = path.parse(fileName);
  let candidatePath = path.join(mailDir, fileName);
  let index = 1;

  while (await fileExists(candidatePath)) {
    candidatePath = path.join(mailDir, `${parsed.name}-${index}${parsed.ext}`);
    index += 1;
  }

  return candidatePath;
}

// --- Stockage sécurisé du token JWT (auth backend) ------------------------
// Chiffré via safeStorage (DPAPI sur Windows, Keychain sur macOS, libsecret
// sur Linux). Un fichier séparé de data.json, indépendant du dossier de
// stockage OneDrive choisi par l'utilisateur.
const AUTH_TOKENS_FILE = () => path.join(app.getPath('userData'), 'auth-tokens.json');

async function readAuthTokensFile() {
  try {
    const raw = await fs.readFile(AUTH_TOKENS_FILE(), 'utf-8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function writeAuthTokensFile(data) {
  await fs.writeFile(AUTH_TOKENS_FILE(), JSON.stringify(data), 'utf-8');
}

ipcMain.handle('auth:save-token', async (event, userId, token) => {
  if (!safeStorage.isEncryptionAvailable()) {
    // Pas de chiffrement OS disponible (rare, ex: certains Linux sans keyring) --
    // on stocke quand même plutôt que de bloquer la connexion, mieux qu'un crash.
    const all = await readAuthTokensFile();
    all[userId] = { plain: token };
    await writeAuthTokensFile(all);
    return { success: true, encrypted: false };
  }
  const encrypted = safeStorage.encryptString(token).toString('base64');
  const all = await readAuthTokensFile();
  all[userId] = { encrypted };
  await writeAuthTokensFile(all);
  return { success: true, encrypted: true };
});

ipcMain.handle('auth:get-token', async (event, userId) => {
  const all = await readAuthTokensFile();
  const entry = all[userId];
  if (!entry) return null;
  if (entry.plain !== undefined) return entry.plain;
  try {
    return safeStorage.decryptString(Buffer.from(entry.encrypted, 'base64'));
  } catch {
    return null;
  }
});

ipcMain.handle('auth:clear-token', async (event, userId) => {
  const all = await readAuthTokensFile();
  delete all[userId];
  await writeAuthTokensFile(all);
  return { success: true };
});

// Handler pour sélectionner un dossier projet
ipcMain.handle('select-project-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Sélectionner le dossier du projet'
  });

  if (result.canceled) {
    return { success: false, canceled: true };
  }

  const folderPath = result.filePaths[0];
  const folderName = path.basename(folderPath);

  return { success: true, path: folderPath, name: folderName };
});

// ============================================
// HANDLERS POUR LES NOTIFICATIONS DESKTOP
// ============================================

// Handler pour envoyer une notification native
ipcMain.handle('send-notification', async (_event, title, body, tag, leaveId) => {
  try {
    // Vérifier si les notifications sont supportées
    if (!Notification.isSupported()) {
      console.warn('⚠️ Notifications non supportées sur ce système');
      return { success: false, error: 'Notifications not supported' };
    }

    // Créer et afficher la notification
    const notification = new Notification({
      title,
      body,
      icon: path.join(__dirname, 'src/assets/icon.png'),
      tag, // Évite les doublons avec le même tag
      silent: true, // Pas de son système (on joue notre propre son)
    });

    notification.show();

    // Log pour debug
    console.log(`🔔 [ELECTRON] Notification envoyée: "${title}"`);

    // Gérer le clic sur la notification (focus sur la fenêtre)
    // (la fenêtre peut être cachée dans la zone de notification : on la réaffiche)
    notification.on('click', () => {
      if (leaveId) openLeaveFromLink(String(leaveId));
      else showMainWindow();
    });

    return { success: true };
  } catch (error) {
    console.error('❌ [ELECTRON] Erreur notification:', error);
    return { success: false, error: error.message };
  }
});

// Handler pour demander la permission de notifications
ipcMain.handle('request-notification-permission', async () => {
  try {
    // Sur Electron, les notifications sont toujours autorisées si supportées
    const hasPermission = Notification.isSupported();
    console.log(`🔔 [ELECTRON] Permission notifications: ${hasPermission ? 'accordée' : 'refusée'}`);
    return hasPermission;
  } catch (error) {
    console.error('❌ [ELECTRON] Erreur permission:', error);
    return false;
  }
});

// ============================================
// CAST — Google Home / Chromecast integration
// ============================================
const castService = require('./cast-service');

// Découverte des appareils Cast sur le réseau local (mDNS)
ipcMain.handle('cast:discover', async () => {
  try {
    const devices = await castService.discoverDevices(5000);
    return { success: true, devices };
  } catch (error) {
    console.error('[CAST] Erreur découverte:', error);
    return { success: false, devices: [], error: error.message };
  }
});

// Lancement du cast vers un appareil (host, port, appId?)
ipcMain.handle('cast:launch', async (_event, host, port, appId) => {
  try {
    const localIP = castService.getLocalIP();
    let appUrl;

    if (isDev) {
      appUrl = `http://${localIP}:5173`;
    } else {
      const distPath = path.join(__dirname, 'dist');
      const castPort = await castService.startCastServer(distPath);
      appUrl = `http://${localIP}:${castPort}`;
    }

    console.log(`[CAST] → ${host}:${port || 8009}  URL: ${appUrl}  appId: ${appId || 'défaut'}`);
    const result = await castService.castUrl(host, port, appUrl, appId || null);
    return { success: true, url: appUrl, ...result };
  } catch (error) {
    console.error('[CAST] Erreur lancement:', error);
    return { success: false, error: error.message };
  }
});

// Retourne l'URL du receiver pour l'enregistrement Google Cast
ipcMain.handle('cast:get-receiver-url', async () => {
  try {
    const localIP = castService.getLocalIP();
    let receiverUrl;
    if (isDev) {
      receiverUrl = `http://${localIP}:5173/cast-receiver.html`;
    } else {
      const distPath = path.join(__dirname, 'dist');
      const castPort = await castService.startCastServer(distPath);
      receiverUrl = `http://${localIP}:${castPort}/cast-receiver.html`;
    }
    return { success: true, receiverUrl };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Arrêter le serveur Cast HTTP (utile quand l'app se ferme)
app.on('before-quit', () => {
  isQuitting = true;
  castService.stopCastServer();
  if (icsHttpServer) {
    icsHttpServer.close();
    icsHttpServer = null;
  }
});

// Handler pour logger les erreurs dans un fichier
ipcMain.handle('log-error', async (_event, errorLog) => {
  try {
    const logsDir = path.join(app.getPath('userData'), 'logs');
    const logFile = path.join(logsDir, 'errors.log');

    // Créer le dossier logs s'il n'existe pas
    await fs.mkdir(logsDir, { recursive: true });

    // Formater l'erreur
    const formattedError = `
================================================================================
[${errorLog.timestamp}] ${errorLog.boundary}
================================================================================
Message: ${errorLog.message}

Stack Trace:
${errorLog.stack}

Component Stack:
${errorLog.componentStack}

================================================================================

`;

    // Ajouter au fichier de log (append)
    await fs.appendFile(logFile, formattedError, 'utf8');

    console.log('🪵 [ELECTRON] Erreur loggée dans:', logFile);
    return { success: true, logPath: logFile };
  } catch (error) {
    console.error('❌ [ELECTRON] Impossible de logger l\'erreur:', error);
    return { success: false, error: error.message };
  }
});

// ── Outlook / ICS ──────────────────────────────────────────────────────────

// Serveur HTTP local pour abonnement live Outlook
let icsHttpServer = null;
let icsHttpFilePath = null;
const ICS_SERVER_PORT = 27182;

ipcMain.handle('outlook:start-http-server', async (_event, filePath) => {
  try {
    icsHttpFilePath = filePath;

    // Fermer le serveur précédent s'il existe
    if (icsHttpServer) {
      await new Promise(resolve => icsHttpServer.close(resolve));
      icsHttpServer = null;
    }

    icsHttpServer = http.createServer(async (req, res) => {
      if (req.url === '/todox.ics' || req.url === '/') {
        try {
          const content = await fs.readFile(icsHttpFilePath, 'utf-8');
          res.writeHead(200, {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': 'inline; filename="todox-tasks.ics"',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(content);
        } catch (err) {
          res.writeHead(404);
          res.end('ICS file not found');
        }
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });

    await new Promise((resolve, reject) => {
      icsHttpServer.listen(ICS_SERVER_PORT, '127.0.0.1', resolve);
      icsHttpServer.on('error', reject);
    });

    const url = `http://localhost:${ICS_SERVER_PORT}/todox.ics`;
    console.log('🌐 [ICS SERVER] Démarré:', url);
    return { success: true, url, port: ICS_SERVER_PORT };
  } catch (err) {
    console.error('❌ [ICS SERVER] Erreur démarrage:', err.message);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('outlook:stop-http-server', async () => {
  if (icsHttpServer) {
    await new Promise(resolve => icsHttpServer.close(resolve));
    icsHttpServer = null;
    console.log('🛑 [ICS SERVER] Arrêté');
  }
  return { success: true };
});

ipcMain.handle('outlook:get-server-url', () => {
  if (icsHttpServer && icsHttpServer.listening) {
    return { success: true, url: `http://localhost:${ICS_SERVER_PORT}/todox.ics`, port: ICS_SERVER_PORT };
  }
  return { success: false };
});

// Fetch une URL ICS (HTTP/HTTPS GET natif Node.js)
ipcMain.handle('outlook:fetch-url', (_event, url) => {
  return new Promise((resolve) => {
    try {
      const parsedUrl = new URL(url);
      const lib = parsedUrl.protocol === 'https:' ? https : http;
      lib.get(url, { timeout: 15000 }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve({ success: true, data }));
        res.on('error', (err) => resolve({ success: false, error: err.message }));
      }).on('error', (err) => resolve({ success: false, error: err.message }))
        .on('timeout', () => resolve({ success: false, error: 'Timeout lors du fetch ICS' }));
    } catch (err) {
      resolve({ success: false, error: err.message });
    }
  });
});

// Écrire le fichier todox-tasks.ics
ipcMain.handle('outlook:write-ics', async (_event, filePath, content) => {
  try {
    await fs.writeFile(filePath, content, 'utf-8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Obtenir le chemin de l'export ICS (même dossier que storagePath)
ipcMain.handle('outlook:get-ics-path', (_event, storagePath) => {
  try {
    const icsPath = path.join(storagePath, 'todox-tasks.ics');
    return { success: true, path: icsPath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('outlook:save-dropped-mail', async (_event, storagePath, fileName, bytes) => {
  try {
    if (!storagePath) {
      return { success: false, error: 'Chemin de stockage Outlook indisponible' };
    }

    const safeFileName = sanitizeDroppedMailFileName(fileName);
    if (!safeFileName) {
      return { success: false, error: 'Nom de fichier Outlook invalide' };
    }

    const mailDir = path.join(storagePath, 'outlook-mails');
    await ensureDirectory(mailDir);

    const outputPath = await buildUniqueMailPath(mailDir, safeFileName);
    const normalizedBytes = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes || []);
    await fs.writeFile(outputPath, Buffer.from(normalizedBytes));

    return { success: true, path: outputPath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
