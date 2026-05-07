const { app, BrowserWindow, ipcMain, Notification, shell } = require('electron');
const { exec, execFile } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');

if (require('electron-squirrel-startup')) app.quit();

// ── 自動アップデート（パッケージ済みビルドのみ有効） ───────────
if (app.isPackaged) {
  const { updateElectronApp } = require('update-electron-app');
  updateElectronApp({ notifyUser: true });
}

// ── Stripe設定（server/をデプロイ後に実際のURLへ変更） ──────
const STRIPE_CHECKOUT_ONCE = 'https://buy.stripe.com/14A14pekU0pn3Ip3w88og07';
const STRIPE_CHECKOUT_SUB  = 'https://buy.stripe.com/YOUR_SUB_PAYMENT_LINK';
const LICENSE_VALIDATE_URL = 'https://server-livid-rho-77.vercel.app/api/validate';

// ── 定数 ─────────────────────────────────────────────
const HOME = os.homedir();
const VALID_CACHE_KEYS = new Set(['appCache', 'logs', 'tmp', 'npmCache', 'pipCache', 'brewCache']);
const VALID_INTERVALS  = new Set(['weekly', 'biweekly', 'monthly']);
const CACHE_DIRS = {
  appCache: path.join(HOME, 'Library', 'Caches'),
  logs:     path.join(HOME, 'Library', 'Logs'),
  tmp:      '/private/tmp',
};

// ── ゴミ箱定数 ────────────────────────────────────────
const TRASH_DIR      = path.join(HOME, '.maccleanagent', 'trash');
const TRASH_METADATA = path.join(TRASH_DIR, '_metadata.json');

// ── 設定ファイル管理 ──────────────────────────────────
function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}
function getLicensePath() {
  return path.join(app.getPath('userData'), 'license.json');
}
function getFreeUsagePath() {
  return path.join(app.getPath('userData'), 'free_usage.json');
}
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8')); }
  catch { return { autoClean: false, interval: 'weekly', lastRun: null }; }
}
function loadLicense() {
  try { return JSON.parse(fs.readFileSync(getLicensePath(), 'utf8')); }
  catch { return { key: null, valid: false }; }
}
function loadFreeUsage() {
  try { return JSON.parse(fs.readFileSync(getFreeUsagePath(), 'utf8')); }
  catch { return { lastCleanAt: null }; }
}
async function saveSettingsFile(s) {
  await fs.promises.writeFile(getSettingsPath(), JSON.stringify(s));
}
async function saveLicenseFile(data) {
  await fs.promises.writeFile(getLicensePath(), JSON.stringify(data));
}
async function saveFreeUsage(data) {
  await fs.promises.writeFile(getFreeUsagePath(), JSON.stringify(data));
}

// ── ゴミ箱メタデータ管理 ──────────────────────────────
async function loadTrashMetadata() {
  try {
    const raw = await fs.promises.readFile(TRASH_METADATA, 'utf8');
    return JSON.parse(raw);
  } catch {
    return { items: [] };
  }
}
async function saveTrashMetadata(meta) {
  await fs.promises.mkdir(TRASH_DIR, { recursive: true });
  await fs.promises.writeFile(TRASH_METADATA, JSON.stringify(meta, null, 2));
}

// ── 古いゴミ箱アイテムの自動削除（30日超） ───────────
async function purgeOldTrash() {
  try {
    const meta = await loadTrashMetadata();
    const thirtyDaysAgo = Date.now() - 30 * 86400000;
    const remaining = [];
    for (const item of meta.items) {
      const trashedAt = new Date(item.trashedAt).getTime();
      if (isNaN(trashedAt)) continue;
      if (trashedAt < thirtyDaysAgo) {
        const trashFilePath = path.join(TRASH_DIR, item.id + path.extname(item.name));
        await fs.promises.unlink(trashFilePath).catch(() => {});
      } else {
        remaining.push(item);
      }
    }
    if (remaining.length !== meta.items.length) {
      await saveTrashMetadata({ items: remaining });
    }
  } catch {
    // 起動時の自動削除なので失敗しても続行
  }
}

// ── 自動クリーンスケジューラ ──────────────────────────
let autoCleanInterval = null;
function scheduleAutoClean() {
  autoCleanInterval = setInterval(async () => {
    const s = loadSettings();
    if (!s.autoClean) return;
    const now  = Date.now();
    const last = s.lastRun ? new Date(s.lastRun).getTime() : 0;
    const ms   = s.interval === 'weekly' ? 7 * 86400000
               : s.interval === 'biweekly' ? 14 * 86400000
               : 30 * 86400000;
    if (now - last < ms) return;

    try {
      await Promise.all(
        Object.values(CACHE_DIRS).map(dir =>
          fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
        )
      );
      const fresh = loadSettings();
      fresh.lastRun = new Date().toISOString();
      await saveSettingsFile(fresh);
      if (Notification.isSupported()) {
        new Notification({ title: 'MacCleanAgent', body: 'Auto clean completed ✅' }).show();
      }
    } catch {}
  }, 60 * 60 * 1000);
}

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 520,
    height: 700,
    resizable: false,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#1c1c1e',
    webPreferences: {
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadURL(MAIN_WINDOW_WEBPACK_ENTRY);
}

// ── カスタムURLスキーム登録（maccleanagent://） ──────────
app.setAsDefaultProtocolClient('maccleanagent');

// macOS: アプリ起動済みの場合に open-url イベントで受け取る
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

async function handleDeepLink(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'activate') return;
    const key = parsed.searchParams.get('key');
    if (!key || typeof key !== 'string') return;
    const sanitized = key.trim().replace(/[^A-Za-z0-9\-]/g, '');
    if (sanitized.length < 8) return;

    const response = await fetch(`${LICENSE_VALIDATE_URL}?key=${encodeURIComponent(sanitized)}`, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return;
    const json = await response.json();
    if (json.valid === true) {
      await saveLicenseFile({ key: sanitized, valid: true, plan: json.plan || 'once' });
      // レンダラーに通知してUIを即時更新
      const wins = BrowserWindow.getAllWindows();
      if (wins.length > 0) {
        wins[0].webContents.send('license-activated', { plan: json.plan || 'once' });
      }
    }
  } catch {}
}

app.whenReady().then(() => {
  createWindow();
  scheduleAutoClean();
  purgeOldTrash();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (autoCleanInterval) clearInterval(autoCleanInterval);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── ストレージ情報（APFSに対応） ──────────────────────
ipcMain.handle('get-storage-info', async () => {
  return new Promise((resolve) => {
    exec('df -k / 2>/dev/null', (err, stdout) => {
      if (err || !stdout) return resolve({ total: 0, used: 0, free: 0 });
      const lines = stdout.trim().split('\n');
      if (lines.length < 2) return resolve({ total: 0, used: 0, free: 0 });
      const parts = lines[1].split(/\s+/);
      const total = (parseInt(parts[1]) || 0) * 1024;
      const free  = (parseInt(parts[3]) || 0) * 1024;
      resolve({ total, used: total - free, free });
    });
  });
});

// ── キャッシュスキャン ─────────────────────────────────
ipcMain.handle('scan-caches', async () => {
  const targets = [
    { key: 'appCache',  path: CACHE_DIRS.appCache,                      label_en: 'App Cache',       label_ja: 'アプリキャッシュ',   icon: '🗂️' },
    { key: 'logs',      path: CACHE_DIRS.logs,                           label_en: 'System Logs',     label_ja: 'システムログ',       icon: '📋' },
    { key: 'tmp',       path: CACHE_DIRS.tmp,                            label_en: 'Temp Files',      label_ja: '一時ファイル',       icon: '📦' },
    { key: 'npmCache',  path: path.join(HOME, '.npm', '_cacache'),       label_en: 'npm Cache',       label_ja: 'npmキャッシュ',      icon: '📦' },
    { key: 'pipCache',  path: path.join(HOME, 'Library', 'Caches', 'pip'), label_en: 'pip Cache',    label_ja: 'pipキャッシュ',      icon: '🐍' },
    { key: 'brewCache', path: path.join(HOME, 'Library', 'Caches', 'Homebrew'), label_en: 'Homebrew Cache', label_ja: 'Homebrewキャッシュ', icon: '🍺' },
  ];

  const results = await Promise.all(targets.map(t => new Promise(resolve => {
    execFile('du', ['-sk', t.path], (err, stdout) => {
      const bytes = err ? 0 : (parseInt((stdout || '0').split('\t')[0]) || 0) * 1024;
      resolve({ ...t, bytes });
    });
  })));

  return results;
});

// ── クリーン実行（無料プラン週1回制限付き） ─────────────
ipcMain.handle('run-clean', async (event, keys) => {
  if (!Array.isArray(keys)) return { success: false };
  const safeKeys = keys.filter(k => typeof k === 'string' && VALID_CACHE_KEYS.has(k));
  if (!safeKeys.length) return { success: true };

  // 無料プランの週1回制限チェック
  const license = loadLicense();
  const isFree = !license.valid;
  if (isFree) {
    const usage = loadFreeUsage();
    if (usage.lastCleanAt) {
      const lastCleanMs = new Date(usage.lastCleanAt).getTime();
      const sevenDaysMs = 7 * 86400000;
      const elapsed = Date.now() - lastCleanMs;
      if (elapsed < sevenDaysMs) {
        const nextCleanAt = new Date(lastCleanMs + sevenDaysMs).toISOString();
        return { success: false, reason: 'weekly_limit', nextCleanAt };
      }
    }
  }

  const dirKeys  = safeKeys.filter(k => CACHE_DIRS[k]);
  const toolKeys = safeKeys.filter(k => !CACHE_DIRS[k]);

  const dirCleans = dirKeys.map(k =>
    fs.promises.rm(CACHE_DIRS[k], { recursive: true, force: true }).catch(() => {})
  );

  const toolCmds = {
    npmCache:  () => new Promise(r => exec('npm cache clean --force 2>/dev/null; true', r)),
    pipCache:  () => new Promise(r => exec('pip cache purge 2>/dev/null; true', r)),
    brewCache: () => new Promise(r => exec('brew cleanup 2>/dev/null; true', r)),
  };
  const toolCleans = toolKeys.map(k => toolCmds[k]?.() ?? Promise.resolve());

  await Promise.all([...dirCleans, ...toolCleans]);

  // 無料ユーザーの場合は lastCleanAt を更新
  if (isFree) {
    await saveFreeUsage({ lastCleanAt: new Date().toISOString() });
  }

  return { success: true };
});

// ── 無料クリーンステータス取得 ────────────────────────
ipcMain.handle('get-free-clean-status', () => {
  const license = loadLicense();
  const isFree = !license.valid;
  if (!isFree) {
    return { canClean: true, nextCleanAt: null };
  }
  const usage = loadFreeUsage();
  if (!usage.lastCleanAt) {
    return { canClean: true, nextCleanAt: null };
  }
  const lastCleanMs = new Date(usage.lastCleanAt).getTime();
  const sevenDaysMs = 7 * 86400000;
  const elapsed = Date.now() - lastCleanMs;
  if (elapsed >= sevenDaysMs) {
    return { canClean: true, nextCleanAt: null };
  }
  const nextCleanAt = new Date(lastCleanMs + sevenDaysMs).toISOString();
  return { canClean: false, nextCleanAt };
});

// ── 通知 ──────────────────────────────────────────────
ipcMain.handle('send-notification', (event, opts) => {
  if (!opts || typeof opts !== 'object') return;
  const title = String(opts.title ?? '').slice(0, 100);
  const body  = String(opts.body  ?? '').slice(0, 300);
  if (Notification.isSupported()) new Notification({ title, body }).show();
});

// ── 大きいファイルスキャン ─────────────────────────────
ipcMain.handle('scan-large-files', async () => {
  return new Promise(resolve => {
    const cmd = `find "${HOME}" -type f -size +51200k \
      -not -path "*/node_modules/*" \
      -not -path "*/.git/*" \
      -not -path "*/Library/Developer/*" \
      -not -path "*/Library/Xcode/*" \
      -print0 2>/dev/null | xargs -0 -I{} du -sk "{}" 2>/dev/null | sort -rn | head -15`;
    exec(cmd, { timeout: 30000 }, (err, stdout) => {
      if (!stdout) return resolve([]);
      const files = stdout.trim().split('\n').filter(Boolean).map(line => {
        const tab = line.indexOf('\t');
        const bytes    = (parseInt(line.slice(0, tab)) || 0) * 1024;
        const filePath = line.slice(tab + 1);
        return { path: filePath, name: path.basename(filePath), shortPath: filePath.replace(HOME, '~'), bytes };
      }).filter(f => f.bytes > 0);
      resolve(files);
    });
  });
});

// ── ファイル削除（Proユーザー専用・ゴミ箱移動） ─────────
ipcMain.handle('delete-file', async (event, filePath) => {
  if (typeof filePath !== 'string' || filePath.length > 4096) {
    return { success: false, error: 'invalid path' };
  }
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(HOME + path.sep)) {
    return { success: false, error: 'path not allowed' };
  }

  // Proユーザーのみ利用可能
  const license = loadLicense();
  if (!license.valid) {
    return { success: false, error: 'pro_required' };
  }

  try {
    // ゴミ箱ディレクトリを作成（なければ）
    await fs.promises.mkdir(TRASH_DIR, { recursive: true });

    // ファイル情報取得
    const stat = await fs.promises.stat(resolved);
    const bytes = stat.size;
    const name = path.basename(resolved);
    const ext = path.extname(name);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const trashFileName = id + ext;
    const trashFilePath = path.join(TRASH_DIR, trashFileName);

    // ゴミ箱へ移動
    await fs.promises.rename(resolved, trashFilePath);

    // メタデータ更新
    const meta = await loadTrashMetadata();
    meta.items.push({
      id,
      originalPath: resolved,
      name,
      bytes,
      trashedAt: new Date().toISOString(),
    });
    await saveTrashMetadata(meta);

    return { success: true };
  } catch (err) {
    return { success: false, error: err.code || err.message };
  }
});

// ── ゴミ箱アイテム一覧 ────────────────────────────────
ipcMain.handle('get-trash-items', async () => {
  try {
    const meta = await loadTrashMetadata();
    // 新しい順にソート
    const sorted = [...meta.items].sort((a, b) =>
      new Date(b.trashedAt).getTime() - new Date(a.trashedAt).getTime()
    );
    return sorted.map(item => ({
      ...item,
      path: item.originalPath,
      deletedAt: item.trashedAt,
    }));
  } catch (err) {
    return [];
  }
});

// ── ファイル復元 ───────────────────────────────────────
ipcMain.handle('restore-file', async (event, id) => {
  if (typeof id !== 'string') {
    return { success: false, error: 'invalid id' };
  }
  // IDをサニタイズ
  const safeId = id.replace(/[^A-Za-z0-9\-]/g, '');
  if (!safeId) {
    return { success: false, error: 'invalid id' };
  }

  try {
    const meta = await loadTrashMetadata();
    const itemIndex = meta.items.findIndex(i => i.id === safeId);
    if (itemIndex === -1) {
      return { success: false, error: 'item not found' };
    }

    const item = meta.items[itemIndex];
    const ext = path.extname(item.name);
    const trashFilePath = path.join(TRASH_DIR, safeId + ext);

    // 復元先パスのバリデーション
    const resolvedRestore = path.resolve(item.originalPath);
    if (!resolvedRestore.startsWith(HOME + path.sep)) {
      return { success: false, error: 'invalid restore path' };
    }

    // 元のパスが既に存在する場合は _restored を付加
    let restorePath = resolvedRestore;
    try {
      await fs.promises.access(restorePath);
      // ファイルが存在する場合、_restored を付加
      const baseName = path.basename(restorePath, ext);
      const dir = path.dirname(restorePath);
      restorePath = path.join(dir, baseName + '_restored' + ext);
    } catch {
      // ファイルが存在しない場合はそのまま使用
    }

    // 復元先ディレクトリを作成（なければ）
    await fs.promises.mkdir(path.dirname(restorePath), { recursive: true });

    // 復元
    await fs.promises.rename(trashFilePath, restorePath);

    // メタデータからアイテムを削除
    meta.items.splice(itemIndex, 1);
    await saveTrashMetadata(meta);

    return { success: true, restoredPath: restorePath };
  } catch (err) {
    return { success: false, error: err.code || err.message };
  }
});

// ── ゴミ箱を空にする ──────────────────────────────────
ipcMain.handle('empty-trash', async () => {
  try {
    const meta = await loadTrashMetadata();
    // ゴミ箱内の全ファイルを完全削除
    for (const item of meta.items) {
      const ext = path.extname(item.name);
      const trashFilePath = path.join(TRASH_DIR, item.id + ext);
      await fs.promises.unlink(trashFilePath).catch(() => {});
    }
    // メタデータをクリア
    await saveTrashMetadata({ items: [] });
    return { success: true };
  } catch (err) {
    return { success: false, error: err.code || err.message };
  }
});

// ── 設定の読み書き ─────────────────────────────────────
ipcMain.handle('get-settings', () => loadSettings());
ipcMain.handle('save-settings', async (event, settings) => {
  if (!settings || typeof settings !== 'object') return { ok: false };
  const safe = {
    autoClean: Boolean(settings.autoClean),
    interval:  VALID_INTERVALS.has(settings.interval) ? settings.interval : 'weekly',
    lastRun:   typeof settings.lastRun === 'string' ? settings.lastRun : null,
  };
  await saveSettingsFile(safe);
  return { ok: true };
});

// ── ライセンス管理 ─────────────────────────────────────
ipcMain.handle('get-license', () => loadLicense());

ipcMain.handle('validate-license', async (event, key) => {
  if (typeof key !== 'string' || key.length < 8 || key.length > 100) {
    return { valid: false, error: 'Invalid key format' };
  }
  const sanitizedKey = key.trim().replace(/[^A-Za-z0-9\-]/g, '');
  if (sanitizedKey.length < 8) return { valid: false, error: 'Invalid key format' };

  try {
    const url = `${LICENSE_VALIDATE_URL}?key=${encodeURIComponent(sanitizedKey)}`;
    const response = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return { valid: false, error: 'Server error' };
    const json = await response.json();
    if (json.valid === true) {
      await saveLicenseFile({ key: sanitizedKey, valid: true, plan: json.plan || 'once' });
      return { valid: true, plan: json.plan || 'once' };
    }
    return { valid: false, error: json.error || 'Invalid license key' };
  } catch (err) {
    return { valid: false, error: err.name === 'TimeoutError' ? 'Connection timeout' : 'Network error' };
  }
});

ipcMain.handle('open-checkout', (event, plan) => {
  const url = plan === 'sub' ? STRIPE_CHECKOUT_SUB : STRIPE_CHECKOUT_ONCE;
  shell.openExternal(url);
});
