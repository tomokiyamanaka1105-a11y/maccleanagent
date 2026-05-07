const { Redis } = require('@upstash/redis');

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

async function saveLicense({ licenseKey, stripeCustomerId, stripeSessionId, email, plan }) {
  const data = {
    licenseKey,
    stripeCustomerId: stripeCustomerId || null,
    stripeSessionId,
    email: email || null,
    plan,
    isActive: 1,
    createdAt: new Date().toISOString(),
  };
  await redis.set(`license:${licenseKey}`, JSON.stringify(data));
  await redis.set(`session:${stripeSessionId}`, licenseKey);
}

async function getLicenseBySession(sessionId) {
  const key = await redis.get(`session:${sessionId}`);
  if (!key) return null;
  const raw = await redis.get(`license:${key}`);
  if (!raw) return null;
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

async function getLicenseByKey(licenseKey) {
  const raw = await redis.get(`license:${licenseKey}`);
  if (!raw) return null;
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data.isActive) return null;
  return data;
}

module.exports = { saveLicense, getLicenseBySession, getLicenseByKey };
