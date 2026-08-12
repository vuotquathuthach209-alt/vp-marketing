import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import rateLimit from 'express-rate-limit';
import { assertSecureRuntimeConfig, config } from './config';
import './db';
import authRoutes, { isSuccessfulHotelLoginOutcome } from './routes/auth';
import dataDeletionRouter from './routes/data-deletion';
import occupancyRouter from './routes/occupancy';
import channelConnectionsRouter from './routes/channel-connections';
import { metaChannelsRouter, metaWebhookRouter } from './routes/meta-channels';
import seoWebRouter from './routes/seo-web';
import { isSalesBridgeConfigured } from './services/sonder-sales-bridge';
import { startOccupancyScheduler } from './services/occupancy-scheduler';

assertSecureRuntimeConfig();

const app = express();
const publicDir = path.join(__dirname, '..', 'src', 'public');
const occupancyDeskMode = !/^(0|false|no)$/i.test(process.env.OCCUPANCY_DESK_MODE || 'true');

app.use((_req, res, next) => {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.removeHeader('X-Powered-By');
  next();
});

app.use(express.json({
  limit: '10mb',
  verify: (req: any, _res, buf) => {
    if (buf && buf.length) req.rawBody = Buffer.from(buf);
  },
}));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Only loopback ingress is trusted. proxy-addr walks X-Forwarded-For from the
// right, so a client-supplied leftmost value cannot replace Nginx's remote IP.
app.set('trust proxy', 'loopback');
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Quá nhiều lần đăng nhập. Thử lại sau 15 phút.' },
  standardHeaders: true,
  legacyHeaders: false,
  // Credential failures remain counted. A verified first step (409 requiring
  // property choice) and a completed second step are authenticated outcomes,
  // so undo their provisional hit after the response finishes.
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => isSuccessfulHotelLoginOutcome(
    res.statusCode,
    res.locals.hotelAuthSucceeded === true,
  ),
});
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});
const apiGeneralLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith('/api/health'),
});
app.use('/api/auth/login', loginLimiter);
app.use('/api/auth/register', loginLimiter);
app.use('/webhook', webhookLimiter);
app.use('/api/', apiGeneralLimiter);

if (occupancyDeskMode) {
  // Focused mode exposes only the Revenue Desk shell. Legacy HTML files remain on
  // disk for rollback but are not publicly addressable.
  app.get(['/', '/index.html'], (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));
  for (const asset of ['app.js', 'style.css', 'privacy.html', 'terms.html', 'data-deletion.html']) {
    app.get(`/${asset}`, (_req, res) => res.sendFile(path.join(publicDir, asset)));
  }
} else {
  app.use(express.static(publicDir));
}

const PUBLIC_MEDIA_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.mp4', '.webm', '.mov', '.mp3', '.m4a', '.wav',
]);
app.use('/media', (req, res, next) => {
  let extension = '';
  try { extension = path.extname(decodeURIComponent(req.path)).toLowerCase(); }
  catch { return res.status(400).end(); }
  if (!PUBLIC_MEDIA_EXTENSIONS.has(extension)) return res.status(404).end();
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(config.mediaDir, {
  maxAge: '30d',
  fallthrough: false,
}));

// Phase 0 runtime surface: authentication, lead transport/status, privacy, and
// the existing public blog contract used by sondervn.com.
app.use('/api/auth', authRoutes);
app.use('/api/occupancy', occupancyRouter);
app.use('/api/channels', metaChannelsRouter);
app.use('/api/channels', channelConnectionsRouter);
app.use('/api/seo-web', seoWebRouter);
app.use('/api/data-deletion', dataDeletionRouter);
app.use('/data-deletion', dataDeletionRouter);
app.use('/blog', require('./routes/blog').default);
app.use('/webhook/meta', metaWebhookRouter);

if (!occupancyDeskMode) {
  // Explicit rollback path for the old back-office. Nothing in this block is
  // imported, mounted, polled, or scheduled in focused production mode.
  const authMiddleware = require('./middleware/auth').authMiddleware;
  app.use('/api/settings', require('./routes/settings').default);
  app.use('/api/ai', require('./routes/ai').default);
  app.use('/api/media', require('./routes/media').default);
  app.use('/api/posts', require('./routes/posts').default);
  app.use('/api/auto-post', require('./routes/product-auto-post').default);
  app.use('/api/campaigns', require('./routes/campaigns').default);
  app.use('/api/analytics', require('./routes/analytics').default);
  app.use('/api/retention', require('./routes/retention').default);
  app.use('/api/knowledge', require('./routes/knowledge').default);
  app.use('/api/ota', require('./routes/ota').default);
  app.use('/api/admin', require('./routes/admin').default);
  app.use('/api/onboarding', require('./routes/onboarding').default);
  app.use('/api/monitoring', require('./routes/monitoring').default);
  app.use('/api/hotels-editor', require('./routes/hotels-editor').default);
  app.use('/api/ocr', require('./routes/ocr').default);
  app.use('/api/domain', require('./routes/domain-data').default);
  app.use('/api/seo', authMiddleware, require('./routes/seo').default);
  app.use('/admin/seo', authMiddleware, require('./routes/seo').default);
  app.use('/api/care', authMiddleware, require('./routes/care').default);
  app.use('/admin/care', authMiddleware, require('./routes/care').default);
  app.use('/api/copyright', authMiddleware, require('./routes/copyright').default);
  app.use('/admin/copyright', authMiddleware, require('./routes/copyright').default);
  app.use('/api/publish-log', authMiddleware, require('./routes/publish-log').default);
  app.use('/admin/publish-log', authMiddleware, require('./routes/publish-log').default);
  app.use('/admin/footage', require('./routes/v5-footage').default);
  app.use('/admin/v5t', require('./routes/v5t-admin').default);

  app.get('/api/public/industries', (_req, res) => {
    try { res.json({ items: require('./services/industry').listIndustries() }); }
    catch { res.json({ items: [] }); }
  });
  app.post('/api/public/track', (req, res) => {
    try {
      const { event, meta } = req.body || {};
      if (!event || typeof event !== 'string' || event.length > 60) {
        return res.status(400).json({ error: 'bad event' });
      }
      require('./services/events').trackEvent({
        event: String(event).slice(0, 60),
        meta,
        ip: req.ip,
        ua: String(req.headers['user-agent'] || ''),
      });
      res.json({ ok: true });
    } catch { res.json({ ok: false }); }
  });
  app.get('/api/public/bank-info', (_req, res) => {
    const { db } = require('./db');
    const get = (key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as any)?.value || '';
    const price = (key: string, fallback: number) => {
      const value = get(key);
      return value ? parseInt(value, 10) : fallback;
    };
    res.json({
      bank: { bin: get('bank_bin'), account: get('bank_account'), holder: get('bank_holder'), name: get('bank_name') },
      contact: { zalo: get('admin_zalo'), hotline: get('admin_hotline') },
      prices: {
        starter: price('price_starter', 300000),
        pro: price('price_pro', 600000),
        enterprise: price('price_enterprise', 1500000),
      },
    });
  });
}

app.get('/api/health', (_req, res) => {
  const bridgeRequired = String(process.env.SALES_BRIDGE_REQUIRED || '').toLowerCase() === 'true';
  const bridgeConfigured = isSalesBridgeConfigured();
  const ok = !bridgeRequired || bridgeConfigured;
  res.status(ok ? 200 : 503).json({
    ok,
    time: Date.now(),
    mode: occupancyDeskMode ? 'occupancy-desk' : 'legacy',
    sales_bridge: { required: bridgeRequired, configured: bridgeConfigured },
  });
});

app.use((err: any, req: any, res: any, _next: any) => {
  console.error(`[error] ${req.method} ${req.path}:`, err.message);
  res.status(err.status || 500).json({
    error: config.nodeEnv === 'production' ? 'Internal server error' : err.message,
  });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found' }));
app.use('/webhook', (_req, res) => res.status(404).json({ error: 'webhook endpoint not found' }));

if (!occupancyDeskMode) {
  app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));
} else {
  app.use((_req, res) => res.status(404).send('Not found'));
}

app.listen(config.port, config.bindHost, () => {
  console.log(`Sonder Revenue Desk running at http://${config.bindHost}:${config.port}`);
  console.log(`   Mode: ${occupancyDeskMode ? 'occupancy-desk' : 'legacy'} | TZ: ${config.tz}`);

  if (occupancyDeskMode) {
    startOccupancyScheduler();
  } else {
    require('./services/ota-readonly-guard');
    require('./services/scheduler').startScheduler();
    require('./services/telegram').startBot();
  }
});
