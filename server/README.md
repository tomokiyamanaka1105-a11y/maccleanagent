# MacCleanAgent — Stripe Payment Server

MacCleanAgent 向けの Stripe 決済バックエンド。  
Express.js + Stripe SDK + SQLite (better-sqlite3) で構成し、Vercel にデプロイ可能。

---

## セットアップ

### 1. 依存関係のインストール

```bash
cd server
npm install
```

### 2. 環境変数の設定

```bash
cp .env.example .env
```

`.env` を開いて各値を記入する。

| 変数名 | 説明 |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe ダッシュボード > API キー |
| `STRIPE_WEBHOOK_SECRET` | `stripe listen` またはダッシュボードで取得 |
| `STRIPE_PRICE_ID_ONCE` | 買い切り商品の Price ID |
| `STRIPE_PRICE_ID_SUB` | サブスクリプション商品の Price ID |
| `PORT` | ローカル起動ポート（デフォルト 3000） |
| `DB_PATH` | SQLite ファイルパス（省略時 `./licenses.db`） |

### 3. ローカル起動

```bash
npm start
# または開発用（ファイル変更で自動再起動 Node 18+）
npm run dev
```

### 4. Stripe CLI でローカル webhook テスト

```bash
stripe login
stripe listen --forward-to localhost:3000/webhook
```

別ターミナルでテストイベントを送信：

```bash
stripe trigger checkout.session.completed
```

---

## エンドポイント

### `POST /webhook`

Stripe の webhook を受け取るエンドポイント。

- **署名検証**: `STRIPE_WEBHOOK_SECRET` で必ず検証
- 対応イベント: `checkout.session.completed`
- 処理内容: ユニークなライセンスキーを生成して SQLite に保存

**ライセンスキー形式**

```
MACCLEAN-XXXXXXXX-XXXX-XXXX-XXXXXXXXXXXX
```

---

### `GET /success?session_id=<Stripe Session ID>`

購入完了後に Stripe からリダイレクトされるページ。  
ライセンスキーをコピーボタン付きで表示する。

Stripe ダッシュボードの Checkout 設定で以下の URL を指定：

```
https://<your-domain>/success?session_id={CHECKOUT_SESSION_ID}
```

---

### `GET /api/validate?key=<ライセンスキー>`

Electron アプリからライセンスキーを検証するエンドポイント。

**レスポンス例（有効）**

```json
{ "valid": true, "plan": "once", "email": "user@example.com" }
```

**レスポンス例（無効）**

```json
{ "valid": false }
```

- レート制限: **1 リクエスト / IP / 10 秒**

---

## Vercel へのデプロイ

### 1. Vercel CLI でデプロイ

```bash
npm install -g vercel
vercel
```

### 2. 環境変数を Vercel に登録

```bash
vercel env add STRIPE_SECRET_KEY
vercel env add STRIPE_WEBHOOK_SECRET
vercel env add STRIPE_PRICE_ID_ONCE
vercel env add STRIPE_PRICE_ID_SUB
```

> **注意**: Vercel の Serverless Functions はステートレスなので SQLite はエフェメラルストレージに保存されます。  
> 本番環境では `DB_PATH` を `/tmp/licenses.db` に設定するか、Planetscale / Turso / Neon 等の外部 DB への移行を検討してください。

### 3. Stripe webhook の設定

Vercel のデプロイ URL をコピーして Stripe ダッシュボードで webhook を登録：

```
https://<your-vercel-url>/webhook
```

対象イベント: `checkout.session.completed`

---

## DB スキーマ

```sql
CREATE TABLE licenses (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  license_key       TEXT    NOT NULL UNIQUE,
  stripe_customer_id TEXT,
  stripe_session_id  TEXT    UNIQUE,
  email             TEXT,
  plan              TEXT    NOT NULL CHECK(plan IN ('once', 'sub')),
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  is_active         INTEGER NOT NULL DEFAULT 1
);
```

---

## Electron アプリ側の組み込み例

```js
async function validateLicense(key) {
  const res = await fetch(`https://<your-domain>/api/validate?key=${encodeURIComponent(key)}`);
  const data = await res.json();
  return data; // { valid: true, plan: 'once', email: '...' }
}
```
