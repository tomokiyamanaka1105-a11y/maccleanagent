import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import './i18n/index.js';
import { FREE_KEYS } from './utils/usage.js';

const GB = 1e9;
const fmt = (bytes) => bytes >= GB
  ? (bytes / GB).toFixed(2) + ' GB'
  : (bytes / 1e6).toFixed(0) + ' MB';

// ── ストレージリング ───────────────────────────────────
function StorageRing({ used, total }) {
  if (total === 0) {
    return (
      <div style={{ textAlign: 'center', marginBottom: 24 }}>
        <div style={{ width: 120, height: 120, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: 36, height: 36, border: '3px solid #3a3a3c', borderTopColor: '#0a84ff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        </div>
      </div>
    );
  }
  const pct   = used / total;
  const r     = 45, circ = 2 * Math.PI * r;
  const dash  = circ * pct;
  const color = pct > 0.85 ? '#ff453a' : pct > 0.65 ? '#ff9f0a' : '#30d158';
  return (
    <div style={{ textAlign: 'center', marginBottom: 24 }}>
      <div style={{ position: 'relative', display: 'inline-block' }}>
        <svg width={120} height={120} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={60} cy={60} r={r} fill="none" stroke="#3a3a3c" strokeWidth={10} />
          <circle cx={60} cy={60} r={r} fill="none" stroke={color} strokeWidth={10}
            strokeLinecap="round" strokeDasharray={`${dash} ${circ}`}
            style={{ transition: 'stroke-dasharray 0.8s ease' }} />
        </svg>
        <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', textAlign: 'center' }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#f2f2f7' }}>{fmt(used)}</div>
          <div style={{ fontSize: 11, color: '#8e8e93' }}>used</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 20, fontSize: 12, color: '#8e8e93', marginTop: 8 }}>
        <span>Free <b style={{ color: '#f2f2f7' }}>{fmt(total - used)}</b></span>
        <span>Total <b style={{ color: '#f2f2f7' }}>{fmt(total)}</b></span>
      </div>
    </div>
  );
}

// ── 大きいファイル（Pro） ─────────────────────────────
function LargeFilesTab({ isPro, onShowPaywall, t, lang }) {
  const [files, setFiles] = useState([]);
  const [phase, setPhase] = useState('idle');
  const [deleteError, setDeleteError] = useState('');

  const scan = async () => {
    setPhase('scanning');
    setDeleteError('');
    const result = await window.api.scanLargeFiles();
    setFiles(result);
    setPhase('done');
  };

  const del = async (file) => {
    if (!isPro) { onShowPaywall(); return; }
    if (!confirm(t('confirmDelete', { name: file.name }))) return;
    const result = await window.api.deleteFile(file.path);
    if (result.success) {
      setFiles(f => f.filter(x => x.path !== file.path));
    } else {
      setDeleteError(`${t('deleteFailed')} ${result.error || 'unknown error'}`);
    }
  };

  return (
    <div>
      {phase === 'idle' && (
        <button onClick={scan} style={btnStyle('#ff9f0a')}>
          🔍 {t('scanLargeFiles')}
        </button>
      )}
      {phase === 'scanning' && (
        <div style={{ textAlign: 'center', padding: '20px 0', color: '#8e8e93' }}>
          <div style={{ width: 36, height: 36, margin: '0 auto 12px', border: '3px solid #3a3a3c', borderTopColor: '#ff9f0a', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          {t('scanningLarge')}
        </div>
      )}
      {phase === 'done' && (
        <>
          {deleteError && (
            <div style={{ background: 'rgba(255,69,58,0.15)', borderRadius: 8, padding: '8px 12px', fontSize: 12, color: '#ff453a', marginBottom: 12 }}>
              {deleteError}
            </div>
          )}
          {files.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#8e8e93', padding: '20px 0' }}>{t('noFilesFound')}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 16 }}>
              {files.map(f => (
                <div key={f.path} style={{ background: '#2c2c2e', borderRadius: 10, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 20 }}>📄</span>
                  <div style={{ flex: 1, overflow: 'hidden' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</div>
                    <div style={{ fontSize: 11, color: '#8e8e93', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.shortPath}</div>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#ff9f0a', flexShrink: 0 }}>{fmt(f.bytes)}</div>
                  <button onClick={() => del(f)} style={{ background: isPro ? '#ff453a' : '#636366', border: 'none', borderRadius: 6, color: 'white', fontSize: 11, padding: '4px 8px', cursor: 'pointer', flexShrink: 0 }}>
                    {isPro ? t('deleteBtn') : '🔒'}
                  </button>
                </div>
              ))}
            </div>
          )}
          <button onClick={() => { setFiles([]); setPhase('idle'); setDeleteError(''); }} style={btnStyle('#3a3a3c')}>
            {t('rescan')}
          </button>
        </>
      )}
    </div>
  );
}

// ── 設定（自動クリーン・Pro） ─────────────────────────
function SettingsTab({ isPro, onShowPaywall, t }) {
  const [settings, setSettings] = useState({ autoClean: false, interval: 'weekly', lastRun: null });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    window.api.getSettings().then(setSettings);
  }, []);

  const save = async (next) => {
    if (!isPro) { onShowPaywall(); return; }
    const s = { ...settings, ...next };
    setSettings(s);
    await window.api.saveSettings(s);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const fmtDate = (iso) => iso ? new Date(iso).toLocaleString() : t('none');
  const nextRunDate = () => {
    if (!settings.lastRun) return t('nextBoot');
    const last = new Date(settings.lastRun).getTime();
    const ms = settings.interval === 'weekly'   ? 7  * 86400000
             : settings.interval === 'biweekly' ? 14 * 86400000
             : 30 * 86400000;
    return new Date(last + ms).toLocaleDateString();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ background: '#2c2c2e', borderRadius: 12, padding: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('autoClean')}</div>
            <div style={{ fontSize: 12, color: '#8e8e93', marginTop: 2 }}>{t('autoCleanDesc')}</div>
          </div>
          <div onClick={() => save({ autoClean: !settings.autoClean })} style={{
            width: 44, height: 26, borderRadius: 13, cursor: 'pointer',
            background: settings.autoClean ? '#30d158' : '#3a3a3c',
            position: 'relative', transition: 'background 0.2s',
          }}>
            <div style={{
              position: 'absolute', top: 3, left: settings.autoClean ? 21 : 3,
              width: 20, height: 20, borderRadius: '50%', background: 'white',
              transition: 'left 0.2s',
            }} />
          </div>
        </div>
        {settings.autoClean && (
          <>
            <div style={{ fontSize: 12, color: '#8e8e93', marginBottom: 8 }}>{t('frequency')}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[
                { value: 'biweekly', labelKey: 'biweekly', pro: false },
                { value: 'weekly',   labelKey: 'weekly',   pro: true },
              ].map(({ value, labelKey, pro }) => (
                <button key={value} onClick={() => pro && !isPro ? onShowPaywall() : save({ interval: value })} style={{
                  flex: 1, padding: '8px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13,
                  background: settings.interval === value ? '#0a84ff' : '#3a3a3c',
                  color: 'white', fontWeight: settings.interval === value ? 700 : 400,
                }}>
                  {t(labelKey)}{pro && !isPro ? ' 🔒' : ''}
                </button>
              ))}
            </div>
            <div style={{ marginTop: 12, fontSize: 12, color: '#8e8e93' }}>
              <div>{t('lastRun')} {fmtDate(settings.lastRun)}</div>
              <div>{t('nextRun')} {nextRunDate()}</div>
            </div>
          </>
        )}
      </div>
      {saved && <div style={{ textAlign: 'center', fontSize: 12, color: '#30d158' }}>{t('saved')}</div>}
    </div>
  );
}

// ── ゴミ箱（Pro） ─────────────────────────────────────
function TrashTab({ isPro, onShowPaywall, t }) {
  const [items, setItems]       = useState([]);
  const [phase, setPhase]       = useState('idle'); // idle | loading | done
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!isPro) return;
    setPhase('loading');
    window.api.getTrashItems().then(result => {
      setItems(result || []);
      setPhase('done');
    }).catch(() => {
      setItems([]);
      setPhase('done');
    });
  }, [isPro]);

  const restore = async (item) => {
    const result = await window.api.restoreFile(item.id);
    if (result.success) {
      setItems(prev => prev.filter(x => x.path !== item.path));
      setFeedback(t('restoreSuccess'));
    } else {
      setFeedback(t('restoreFailed'));
    }
    setTimeout(() => setFeedback(''), 2500);
  };

  const emptyTrash = async () => {
    if (!confirm(t('emptyTrashConfirm'))) return;
    await window.api.emptyTrash();
    setItems([]);
  };

  if (!isPro) {
    return (
      <div style={{ textAlign: 'center', padding: '24px 0' }}>
        <div style={{ fontSize: 44, marginBottom: 12 }}>🗑️</div>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>{t('trashTitle')}</div>
        <div style={{ fontSize: 12, color: '#8e8e93', marginBottom: 20 }}>{t('proTrashDesc')}</div>
        <button onClick={onShowPaywall} style={btnStyle('#0a84ff')}>🔒 {t('paywallTitle')}</button>
      </div>
    );
  }

  if (phase === 'loading') {
    return (
      <div style={{ textAlign: 'center', padding: '20px 0', color: '#8e8e93' }}>
        <div style={{ width: 36, height: 36, margin: '0 auto 12px', border: '3px solid #3a3a3c', borderTopColor: '#ff453a', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    );
  }

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10 }}>
        {t('trashTitle')}
      </div>

      {feedback && (
        <div style={{ background: 'rgba(48,209,88,0.15)', borderRadius: 8, padding: '8px 12px', fontSize: 12, color: '#30d158', marginBottom: 12 }}>
          {feedback}
        </div>
      )}

      {items.length === 0 ? (
        <div style={{ textAlign: 'center', color: '#8e8e93', padding: '20px 0' }}>{t('trashEmpty')}</div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 16 }}>
            {items.map(item => (
              <div key={item.path} style={{ background: '#2c2c2e', borderRadius: 10, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 20 }}>🗑️</span>
                <div style={{ flex: 1, overflow: 'hidden' }}>
                  <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</div>
                  <div style={{ fontSize: 11, color: '#8e8e93' }}>
                    {item.bytes != null ? fmt(item.bytes) + ' · ' : ''}{t('trashedOn')}: {item.deletedAt ? new Date(item.deletedAt).toLocaleDateString() : '—'}
                  </div>
                </div>
                <button onClick={() => restore(item)} style={{ background: '#0a84ff', border: 'none', borderRadius: 6, color: 'white', fontSize: 11, padding: '4px 10px', cursor: 'pointer', flexShrink: 0 }}>
                  {t('restoreBtn')}
                </button>
              </div>
            ))}
          </div>
          <button onClick={emptyTrash} style={btnStyle('#ff453a')}>
            🗑️ {t('emptyTrash')}
          </button>
        </>
      )}
    </div>
  );
}

// ── ペイウォール ──────────────────────────────────────
function Paywall({ onClose, onActivated, t }) {
  const [licenseKey, setLicenseKey]  = useState('');
  const [activating, setActivating]  = useState(false);
  const [error, setError]            = useState('');
  const [success, setSuccess]        = useState(false);

  const activate = async () => {
    if (!licenseKey.trim() || activating) return;
    setActivating(true);
    setError('');
    try {
      const result = await window.api.validateLicense(licenseKey.trim());
      if (result.valid) {
        setSuccess(true);
        setTimeout(() => { onActivated(); }, 1200);
      } else {
        setError(result.error === 'Network error' ? t('networkError') : t('keyError'));
      }
    } catch {
      setError(t('networkError'));
    }
    setActivating(false);
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100,
      WebkitAppRegion: 'no-drag',
    }}>
      <div style={{
        background: '#2c2c2e', borderRadius: 16, padding: '32px 28px',
        width: 340, textAlign: 'center',
        boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
      }}>
        <div style={{ fontSize: 44, marginBottom: 12 }}>🔒</div>
        <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{t('paywallTitle')}</h3>
        <p style={{ fontSize: 13, color: '#8e8e93', marginBottom: 20 }}>{t('paywallDesc')}</p>

        <button onClick={() => window.api.openCheckout('once')} style={btnStyle('#0a84ff')}>
          {t('buyOnce')}
        </button>
        <button onClick={() => window.api.openCheckout('sub')} style={{ ...btnStyle('#636366'), marginTop: 10 }}>
          {t('subscribe')}
        </button>

        {/* ライセンスキー認証 */}
        <div style={{ marginTop: 20, borderTop: '1px solid #3a3a3c', paddingTop: 16 }}>
          <div style={{ fontSize: 12, color: '#8e8e93', marginBottom: 8, textAlign: 'left' }}>
            {t('haveKey')}
          </div>
          <input
            value={licenseKey}
            onChange={e => { setLicenseKey(e.target.value); setError(''); }}
            onKeyDown={e => e.key === 'Enter' && activate()}
            placeholder={t('keyPlaceholder')}
            disabled={activating || success}
            style={{
              width: '100%', padding: '10px 12px', background: '#3a3a3c', border: '1px solid #48484a',
              borderRadius: 8, color: '#f2f2f7', fontSize: 12, outline: 'none',
              boxSizing: 'border-box', letterSpacing: '0.5px',
            }}
          />
          {error && (
            <div style={{ color: '#ff453a', fontSize: 12, marginTop: 6, textAlign: 'left' }}>{error}</div>
          )}
          {success && (
            <div style={{ color: '#30d158', fontSize: 13, marginTop: 6, fontWeight: 600 }}>{t('activationSuccess')}</div>
          )}
          <button
            onClick={activate}
            disabled={activating || success || !licenseKey.trim()}
            style={{ ...btnStyle('#30d158'), marginTop: 10, opacity: (!licenseKey.trim() || success) ? 0.5 : 1 }}
          >
            {activating ? t('activating') : t('activate')}
          </button>
        </div>

        <button onClick={onClose} style={{ ...btnStyle('transparent'), marginTop: 10, color: '#8e8e93', fontSize: 13 }}>
          {t('closeModal')}
        </button>
      </div>
    </div>
  );
}

// ── 完了モーダル ──────────────────────────────────────
function DoneModal({ freed, onClose, t }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100,
      WebkitAppRegion: 'no-drag',
    }}>
      <div style={{
        background: '#2c2c2e', borderRadius: 16, padding: '32px 28px',
        width: 300, textAlign: 'center',
        animation: 'pop 0.2s ease',
      }}>
        <div style={{ fontSize: 52, marginBottom: 12 }}>✅</div>
        <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>{t('done')}</h3>
        <div style={{ fontSize: 28, fontWeight: 700, color: '#30d158', margin: '12px 0' }}>
          {t('freed')} {fmt(freed)}
        </div>
        <button onClick={onClose} style={btnStyle('#3a3a3c')}>{t('closeModal')}</button>
      </div>
    </div>
  );
}

function btnStyle(bg) {
  return {
    width: '100%', padding: '13px', background: bg, border: 'none',
    borderRadius: 10, color: 'white', fontSize: 15, fontWeight: 700,
    cursor: 'pointer', display: 'block',
  };
}

// ── メインApp ─────────────────────────────────────────
export default function App() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;

  const [storage, setStorage]         = useState({ total: 0, used: 0, free: 0 });
  const [caches, setCaches]           = useState([]);
  const [checked, setChecked]         = useState({});
  const [phase, setPhase]             = useState('idle');
  const [showPaywall, setShowPaywall] = useState(false);
  const [freedBytes, setFreedBytes]   = useState(0);
  const [showDone, setShowDone]       = useState(false);
  const [activeTab, setActiveTab]     = useState('clean');
  const [paid, setPaid]               = useState(false);
  const [canClean, setCanClean]       = useState(true);
  const [nextCleanAt, setNextCleanAt] = useState(null);

  const toggleLang = () => i18n.changeLanguage(lang === 'ja' ? 'en' : 'ja');

  // ライセンス状態をメインプロセスから取得
  useEffect(() => {
    window.api.getLicense().then(lic => {
      if (lic?.valid) setPaid(true);
    });
    // deep link経由の自動認証を受け取る
    window.api.onLicenseActivated(() => {
      setPaid(true);
      setShowPaywall(false);
    });
    window.api.getStorageInfo().then(setStorage);
    // 週1回制限の状態を取得
    window.api.getFreeCleanStatus().then(status => {
      if (status) {
        setCanClean(status.canClean ?? true);
        setNextCleanAt(status.nextCleanAt ?? null);
      }
    }).catch(() => {});
  }, []);

  const handleActivated = useCallback(() => {
    setPaid(true);
    setShowPaywall(false);
  }, []);

  const scan = useCallback(async () => {
    setPhase('scanning');
    try {
      const [info, items] = await Promise.all([
        window.api.getStorageInfo(),
        window.api.scanCaches(),
      ]);
      setStorage(info);
      setCaches(items);
      const init = {};
      items.forEach(i => {
        init[i.key] = i.bytes > 0 && (paid || FREE_KEYS.includes(i.key));
      });
      setChecked(init);
      setPhase('ready');
    } catch {
      setPhase('idle');
    }
  }, [paid]);

  const toggleItem = useCallback((key) => {
    if (!paid && !FREE_KEYS.includes(key)) { setShowPaywall(true); return; }
    setChecked(p => ({ ...p, [key]: !p[key] }));
  }, [paid]);

  const clean = useCallback(async () => {
    // 無料ユーザーの週1回制限チェック
    if (!paid && !canClean) return;
    setPhase('cleaning');
    const keys   = Object.entries(checked).filter(([, v]) => v).map(([k]) => k);
    const freed  = caches.filter(c => checked[c.key]).reduce((s, c) => s + c.bytes, 0);
    const result = await window.api.runClean(keys);
    if (!result.success) {
      // 週次制限で弾かれた場合
      if (result.reason === 'weekly_limit') {
        setCanClean(false);
        setNextCleanAt(result.nextCleanAt ?? null);
      }
      setPhase('ready');
      return;
    }
    setFreedBytes(freed);
    setChecked({});
    setCaches([]);
    setPhase('idle');
    setShowDone(true);
    window.api.getStorageInfo().then(setStorage).catch(() => {});
    window.api.sendNotification({ title: t('notif_title'), body: t('notif_body') }).catch(() => {});
    window.api.getFreeCleanStatus().then(status => {
      if (status) {
        setCanClean(status.canClean ?? true);
        setNextCleanAt(status.nextCleanAt ?? null);
      }
    }).catch(() => {});
  }, [checked, caches, t, paid, canClean]);

  const totalSelected = caches.filter(c => checked[c.key]).reduce((s, c) => s + c.bytes, 0);

  const TABS = [
    { key: 'clean',    label: t('tabClean')    },
    { key: 'large',    label: t('tabLarge')    },
    { key: 'trash',    label: t('tabTrash')    },
    { key: 'settings', label: t('tabSettings') },
  ];

  return (
    <div style={{
      background: '#1c1c1e', color: '#f2f2f7', minHeight: '100vh',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif',
      WebkitAppRegion: 'drag',
    }}>
      {/* タイトルバー（hiddenInset: 左にOS標準トラフィックライトが出る） */}
      <div style={{
        background: '#2c2c2e', padding: '10px 20px 10px 80px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        minHeight: 44,
      }}>
        <span style={{ fontSize: 13, color: '#8e8e93', fontWeight: 600 }}>{t('appName')}</span>
        <button onClick={toggleLang} style={{
          background: 'none', border: '1px solid #48484a', borderRadius: 6,
          color: '#8e8e93', fontSize: 11, padding: '3px 8px', cursor: 'pointer',
          WebkitAppRegion: 'no-drag',
        }}>{t('lang')}</button>
      </div>

      <div style={{ padding: '28px 24px', WebkitAppRegion: 'no-drag' }}>
        <StorageRing used={storage.used} total={storage.total} />

        {/* タブナビ */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#2c2c2e', borderRadius: 10, padding: 4 }}>
          {TABS.map(tab => (
            <button key={tab.key} onClick={() => {
              if (tab.key === 'trash' && !paid) { setShowPaywall(true); return; }
              setActiveTab(tab.key);
            }} style={{
              flex: 1, padding: '7px 4px', border: 'none', borderRadius: 7, fontSize: 11, fontWeight: 600,
              cursor: 'pointer', transition: 'background 0.15s',
              background: activeTab === tab.key ? '#3a3a3c' : 'transparent',
              color: activeTab === tab.key ? '#f2f2f7' : '#8e8e93',
            }}>{tab.label}</button>
          ))}
        </div>

        {activeTab === 'large' && (
          <LargeFilesTab isPro={paid} onShowPaywall={() => setShowPaywall(true)} t={t} lang={lang} />
        )}

        {activeTab === 'trash' && (
          <TrashTab isPro={paid} onShowPaywall={() => setShowPaywall(true)} t={t} />
        )}

        {activeTab === 'settings' && (
          <SettingsTab isPro={paid} onShowPaywall={() => setShowPaywall(true)} t={t} />
        )}

        {activeTab === 'clean' && <>
          <div style={{ textAlign: 'center', marginBottom: 20, fontSize: 12, color: paid ? '#ff9f0a' : '#30d158' }}>
            {paid ? t('proLabel') : t('freeLabel')}
          </div>

          {/* 週1回制限バナー（無料ユーザーのみ） */}
          {!paid && !canClean && (
            <div style={{ background: 'rgba(255,159,10,0.15)', borderRadius: 10, padding: '12px 14px', marginBottom: 14, textAlign: 'center' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#ff9f0a', marginBottom: 4 }}>{t('weeklyLimitReached')}</div>
              {nextCleanAt && (
                <div style={{ fontSize: 12, color: '#8e8e93' }}>
                  {t('nextCleanAvailable')} {new Date(nextCleanAt).toLocaleDateString()}
                </div>
              )}
            </div>
          )}

          {phase === 'idle' && (
            <button
              onClick={!paid && !canClean ? undefined : scan}
              disabled={!paid && !canClean}
              style={{ ...btnStyle(!paid && !canClean ? '#636366' : '#0a84ff'), opacity: !paid && !canClean ? 0.5 : 1, cursor: !paid && !canClean ? 'not-allowed' : 'pointer' }}
            >
              🔍 {t('scan')}
            </button>
          )}

          {phase === 'scanning' && (
            <div style={{ textAlign: 'center', padding: '20px 0', color: '#8e8e93' }}>
              <div style={{ width: 36, height: 36, margin: '0 auto 12px', border: '3px solid #3a3a3c', borderTopColor: '#0a84ff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
              {t('scanning')}
            </div>
          )}

          {phase === 'ready' && (
            <>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10 }}>
                {t('scanTitle')}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 16 }}>
                {caches.map(item => {
                  const locked = !paid && !FREE_KEYS.includes(item.key);
                  return (
                    <div key={item.key} onClick={() => toggleItem(item.key)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 12,
                        background: '#2c2c2e', borderRadius: 10, padding: '12px 14px',
                        cursor: 'pointer', opacity: item.bytes === 0 && !locked ? 0.4 : 1,
                      }}>
                      <span style={{ fontSize: 20, width: 28, textAlign: 'center' }}>{locked ? '🔒' : item.icon}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
                          {lang === 'ja' ? item.label_ja : item.label_en}
                          {locked && <span style={{ fontSize: 10, color: '#ff9f0a', background: 'rgba(255,159,10,0.15)', borderRadius: 4, padding: '1px 5px' }}>Pro</span>}
                        </div>
                        <div style={{ fontSize: 12, color: '#8e8e93' }}>{locked ? t('proOnly') : fmt(item.bytes)}</div>
                      </div>
                      <div style={{
                        width: 20, height: 20, borderRadius: '50%',
                        border: checked[item.key] ? 'none' : '2px solid #636366',
                        background: checked[item.key] ? '#0a84ff' : 'transparent',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        flexShrink: 0, opacity: locked ? 0.3 : 1,
                      }}>
                        {checked[item.key] && <span style={{ fontSize: 11, color: 'white', fontWeight: 700 }}>✓</span>}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{
                background: '#2c2c2e', borderRadius: 10, padding: '14px 16px',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14,
              }}>
                <span style={{ fontSize: 13, color: '#8e8e93' }}>
                  {t('canFree')}
                </span>
                <span style={{ fontSize: 20, fontWeight: 700, color: '#30d158' }}>{fmt(totalSelected)}</span>
              </div>

              <button
                onClick={!paid && !canClean ? undefined : clean}
                disabled={!paid && !canClean}
                style={{ ...btnStyle(!paid && !canClean ? '#636366' : '#30d158'), opacity: !paid && !canClean ? 0.5 : 1, cursor: !paid && !canClean ? 'not-allowed' : 'pointer' }}
              >
                🚀 {t('clean')}
              </button>
            </>
          )}

          {phase === 'cleaning' && (
            <div style={{ textAlign: 'center', padding: '20px 0', color: '#8e8e93' }}>
              <div style={{ width: 36, height: 36, margin: '0 auto 12px', border: '3px solid #3a3a3c', borderTopColor: '#30d158', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
              {t('cleaning')}
            </div>
          )}
        </>}
      </div>

      {showPaywall && <Paywall onClose={() => setShowPaywall(false)} onActivated={handleActivated} t={t} />}
      {showDone    && <DoneModal freed={freedBytes} onClose={() => setShowDone(false)} t={t} />}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes pop  { from { transform: scale(0.9); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        button:hover { opacity: 0.88; }
        button:disabled { cursor: not-allowed; }
        input:focus { border-color: #0a84ff !important; }
      `}</style>
    </div>
  );
}
