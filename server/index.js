if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config();
}

const express = require('express');
const rateLimit = require('express-rate-limit');
const Stripe = require('stripe');
const { v4: uuidv4 } = require('uuid');
const { saveLicense, getLicenseBySession, getLicenseByKey } = require('./db');

const app = express();
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
const PORT = process.env.PORT || 3000;

// ----------------------------------------------------------------
// Stripe webhook: raw body が必要なので最初に登録
// Vercel は body を事前パースするため Buffer/string 両対応
// ----------------------------------------------------------------
app.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const sig = req.headers['stripe-signature'];

    // Vercel 環境では req.body が既に Object になる場合がある
    let rawBody;
    if (Buffer.isBuffer(req.body)) {
      rawBody = req.body;
    } else if (typeof req.body === 'string') {
      rawBody = Buffer.from(req.body);
    } else {
      rawBody = Buffer.from(JSON.stringify(req.body));
    }

    let event;
    try {
      event = stripe.webhooks.constructEvent(
        rawBody,
        sig,
        process.env.STRIPE_WEBHOOK_SECRET
      );
    } catch (err) {
      console.error('Webhook signature verification failed:', err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;

      const existing = await getLicenseBySession(session.id);
      if (existing) {
        return res.json({ received: true });
      }

      const plan = session.mode === 'subscription' ? 'sub' : 'once';
      const raw = uuidv4().toUpperCase();
      const licenseKey = `MACCLEAN-${raw}`;

      try {
        await saveLicense({
          licenseKey,
          stripeCustomerId: session.customer || null,
          stripeSessionId: session.id,
          email: session.customer_details?.email || session.customer_email || null,
          plan,
        });
        console.log(`License created: ${licenseKey} (${plan})`);
      } catch (err) {
        console.error('DB save error:', err.message);
        return res.status(500).json({ error: 'DB error' });
      }
    }

    res.json({ received: true });
  }
);

// ----------------------------------------------------------------
// 以降は通常のミドルウェア
// ----------------------------------------------------------------
app.use(express.json());

// ----------------------------------------------------------------
// GET /success?session_id=XXX  購入完了ページ
// ----------------------------------------------------------------
app.get('/success', async (req, res) => {
  const { session_id } = req.query;

  if (!session_id) {
    return res.status(400).send(renderError('session_id が指定されていません。'));
  }

  const record = await getLicenseBySession(session_id);

  if (!record) {
    return res.send(renderPending(session_id));
  }

  res.send(renderSuccess(record.licenseKey, record.plan, record.email));
});

// ----------------------------------------------------------------
// GET /api/validate?key=XXX  ライセンス検証
// ----------------------------------------------------------------
const validateLimiter = rateLimit({
  windowMs: 10 * 1000,
  max: 1,
  standardHeaders: true,
  legacyHeaders: false,
  message: { valid: false, error: 'Too many requests. Please wait.' },
});

app.get('/api/validate', validateLimiter, async (req, res) => {
  const { key } = req.query;

  if (!key) {
    return res.status(400).json({ valid: false, error: 'key is required' });
  }

  const record = await getLicenseByKey(key.trim());

  if (!record) {
    return res.json({ valid: false });
  }

  res.json({
    valid: true,
    plan: record.plan,
    email: record.email || '',
  });
});

// ----------------------------------------------------------------
// DMGダウンロードリダイレクト
// ----------------------------------------------------------------
app.get('/download', (_req, res) => {
  const url = process.env.DOWNLOAD_URL;
  if (!url) return res.status(503).json({ error: 'Download URL not configured' });
  res.redirect(302, url);
});

// ----------------------------------------------------------------
// ヘルスチェック
// ----------------------------------------------------------------
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// ----------------------------------------------------------------
// サーバー起動（ローカルのみ）
// ----------------------------------------------------------------
if (process.env.NODE_ENV !== 'production' && require.main === module) {
  app.listen(PORT, () => {
    console.log(`MacCleanAgent server running on port ${PORT}`);
  });
}

module.exports = app;

// ----------------------------------------------------------------
// HTML テンプレートヘルパー
// ----------------------------------------------------------------
function baseHtml(title, bodyContent) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background: #1c1c1e;
      color: #f5f5f7;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }

    .card {
      background: #2c2c2e;
      border: 1px solid #3a3a3c;
      border-radius: 18px;
      padding: 48px 40px;
      max-width: 560px;
      width: 100%;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
      text-align: center;
    }

    .icon { font-size: 56px; margin-bottom: 20px; }

    h1 {
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.5px;
      margin-bottom: 12px;
    }

    p {
      color: #aeaeb2;
      font-size: 15px;
      line-height: 1.6;
      margin-bottom: 32px;
    }

    .license-box {
      background: #1c1c1e;
      border: 1px solid #48484a;
      border-radius: 12px;
      padding: 18px 20px;
      font-family: "SF Mono", "Fira Code", "Courier New", monospace;
      font-size: 14px;
      letter-spacing: 0.04em;
      color: #30d158;
      word-break: break-all;
      margin-bottom: 20px;
      user-select: all;
    }

    .btn {
      display: inline-block;
      padding: 12px 32px;
      border-radius: 980px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      border: none;
      transition: opacity 0.15s;
    }
    .btn:active { opacity: 0.75; }
    .btn-primary { background: #0a84ff; color: #fff; }
    .btn-secondary { background: #3a3a3c; color: #f5f5f7; }

    .plan-badge {
      display: inline-block;
      padding: 4px 14px;
      border-radius: 980px;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 28px;
    }
    .plan-once { background: #2c3e50; color: #74b9ff; border: 1px solid #74b9ff44; }
    .plan-sub  { background: #1b2838; color: #6c5ce7; border: 1px solid #6c5ce744; }

    .notice {
      font-size: 13px;
      color: #636366;
      margin-top: 24px;
    }
  </style>
</head>
<body>
  <div class="card">
    ${bodyContent}
  </div>
</body>
</html>`;
}

function renderSuccess(licenseKey, plan, email) {
  const planLabel = plan === 'sub' ? 'サブスクリプション' : '買い切り';
  const planClass = plan === 'sub' ? 'plan-sub' : 'plan-once';

  return baseHtml('購入完了 — MacCleanAgent', `
    <div class="icon">✅</div>
    <h1>ご購入ありがとうございます！</h1>
    <p>MacCleanAgent のライセンスキーが発行されました。<br/>
       アプリにコピー＆ペーストして認証してください。</p>

    <span class="plan-badge ${planClass}">${planLabel}</span>

    <div class="license-box" id="licenseKey">${escapeHtml(licenseKey)}</div>

    <button class="btn btn-primary" onclick="activateApp()">アプリで自動認証する</button>
    <button class="btn btn-secondary" style="margin-top:10px" onclick="copyKey()">キーをコピー（手動入力）</button>

    <p class="notice">
      このキーは大切に保管してください。<br/>
      ${email ? `購入メールアドレス: ${escapeHtml(email)}` : ''}
    </p>

    <script>
      const LICENSE_KEY = ${JSON.stringify(licenseKey)};

      function activateApp() {
        window.location.href = 'maccleanagent://activate?key=' + encodeURIComponent(LICENSE_KEY);
        const btn = document.querySelector('.btn-primary');
        btn.textContent = 'アプリを確認してください ✅';
      }

      function copyKey() {
        navigator.clipboard.writeText(LICENSE_KEY).then(() => {
          const btn = document.querySelector('.btn-secondary');
          btn.textContent = 'コピーしました！';
          setTimeout(() => { btn.textContent = 'キーをコピー（手動入力）'; }, 2000);
        });
      }

      // アプリが開いていれば自動でdeep link起動
      window.addEventListener('load', () => {
        setTimeout(() => activateApp(), 800);
      });
    </script>
  `);
}

function renderPending(sessionId) {
  return baseHtml('処理中… — MacCleanAgent', `
    <div class="icon">⏳</div>
    <h1>ライセンスを準備中です</h1>
    <p>決済が完了しました。ライセンスキーを生成しています。<br/>
       このページは自動で更新されます。</p>

    <script>
      let attempts = 0;
      const timer = setInterval(() => {
        attempts++;
        fetch(location.href)
          .then(r => r.text())
          .then(html => {
            if (html.includes('license-box')) {
              document.open(); document.write(html); document.close();
              clearInterval(timer);
            }
          })
          .catch(() => {});
        if (attempts >= 10) {
          clearInterval(timer);
          document.querySelector('p').textContent = 'ライセンスキーを取得できませんでした。サポート: tomokiyamanaka1105@gmail.com';
        }
      }, 3000);
    </script>

    <p class="notice">session_id: ${escapeHtml(sessionId)}</p>
  `);
}

function renderError(message) {
  return baseHtml('エラー — MacCleanAgent', `
    <div class="icon">❌</div>
    <h1>エラーが発生しました</h1>
    <p>${escapeHtml(message)}</p>
  `);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}
