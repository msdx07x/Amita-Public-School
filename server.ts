import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_CHAT_ID = (process.env.TELEGRAM_CHAT_ID || '8234089146').trim();

// Server-only signing key for authorizing internal application backup requests.
// Falls back to an ephemeral 32-byte key in memory when BACKUP_PROXY_SECRET is unset.
const SIGNING_KEY =
  process.env.BACKUP_PROXY_SECRET && process.env.BACKUP_PROXY_SECRET.trim().length >= 16
    ? process.env.BACKUP_PROXY_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_BACKUP_BYTES = 25 * 1024 * 1024; // 25 MB
const VALID_FILENAME_RE =
  /^SchoolBackup_(?:[A-Za-z0-9_-]{1,48}_)?\d{4}-\d{2}-\d{2}_\d{2}-\d{2}(?:-\d{2})?(?:_\d{2})?\.zip\.enc$/;
const VALID_CHAT_ID_RE = /^-?\d{5,20}$/;

function getBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

function sanitizeCaptionLine(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, maxLen);
}

function redactSecret(text: string, extraSecret?: string): string {
  let out = text;
  const token = getBotToken();
  if (token) {
    out = out.split(token).join('[REDACTED]');
  }
  if (extraSecret && extraSecret.length >= 4) {
    out = out.split(extraSecret).join('[REDACTED]');
  }
  return out;
}

function signAppToken(): { token: string; expiresInMs: number } {
  const payload = JSON.stringify({
    iss: 'scholarledger',
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
    nonce: crypto.randomBytes(8).toString('hex'),
  });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_KEY).update(encoded).digest('base64url');
  return { token: `${encoded}.${sig}`, expiresInMs: TOKEN_TTL_MS };
}

function verifyAppToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', SIGNING_KEY).update(encoded).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      iss?: string;
      exp?: number;
    };
    return parsed.iss === 'scholarledger' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/:(80|443)$/, '');
}

function getAllowedHosts(req: Request): Set<string> {
  const allowed = new Set<string>();
  const addRaw = (val: string | string[] | undefined) => {
    if (!val) return;
    const str = Array.isArray(val) ? val[0] : val;
    const first = str.split(',')[0].trim();
    if (first) allowed.add(normalizeHost(first));
  };

  addRaw(req.headers['x-forwarded-host']);
  addRaw(req.headers.host);

  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      allowed.add(normalizeHost(new URL(appUrl).host));
    } catch {
      // Ignore invalid APP_URL
    }
  }
  return allowed;
}

function isSameOriginRequest(req: Request): boolean {
  const allowedHosts = getAllowedHosts(req);
  const origin = (req.headers.origin || '').toString().trim();
  const referer = (req.headers.referer || '').toString().trim();

  if (origin) {
    try {
      const parsed = new URL(origin);
      if (allowedHosts.has(normalizeHost(parsed.host))) return true;
    } catch {
      return false;
    }
    return false;
  }

  if (referer) {
    try {
      const parsed = new URL(referer);
      if (allowedHosts.has(normalizeHost(parsed.host))) return true;
    } catch {
      return false;
    }
    return false;
  }

  // Allow direct same-host tool/test requests only when custom header is explicitly present
  return req.headers['x-requested-with'] === 'ScholarLedger';
}

// Lightweight in-memory rate limiter for API routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMinute: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'local'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxPerMinute) {
      res.status(429).json({ ok: false, error: 'Too many backup requests. Please wait a moment and retry.' });
      return;
    }
    next();
  };
}

function requireAuthorizedApp(req: Request, res: Response, next: NextFunction): void {
  if (!isSameOriginRequest(req)) {
    res.status(403).json({ ok: false, error: 'Forbidden cross-origin request.' });
    return;
  }
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'Missing application authorization token.' });
    return;
  }
  const token = auth.slice(7).trim();
  if (!verifyAppToken(token)) {
    res.status(401).json({ ok: false, error: 'Invalid or expired authorization token.' });
    return;
  }
  next();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_BACKUP_BYTES,
    files: 1,
  },
});

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ScholarLedger' });
  });

  // Issue short-lived signed authorization token for the frontend app
  app.post('/api/backup/token', rateLimit(60), (req, res) => {
    if (!isSameOriginRequest(req) || req.headers['x-requested-with'] !== 'ScholarLedger') {
      res.status(403).json({ ok: false, error: 'Unauthorized token request.' });
      return;
    }
    const issued = signAppToken();
    res.json({ ok: true, ...issued });
  });

  // Expose ONLY whether TELEGRAM_BOT_TOKEN is configured (never the token itself!)
  app.get('/api/telegram/status', rateLimit(60), (_req, res) => {
    res.json({
      configured: getBotToken().length > 0,
      defaultChatId: DEFAULT_CHAT_ID,
    });
  });

  // Verify Telegram bot configuration with a real Telegram API call
  app.post('/api/telegram/test', rateLimit(15), requireAuthorizedApp, async (req, res) => {
    const botToken = getBotToken();
    if (!botToken) {
      res.status(503).json({
        ok: false,
        code: 'TELEGRAM_NOT_CONFIGURED',
        error:
          'TELEGRAM_BOT_TOKEN is not configured on the server. Add TELEGRAM_BOT_TOKEN to your server environment secrets and restart.',
      });
      return;
    }

    const requestedChatId =
      typeof req.body?.chatId === 'string' && req.body.chatId.trim()
        ? req.body.chatId.trim()
        : DEFAULT_CHAT_ID;

    if (!VALID_CHAT_ID_RE.test(requestedChatId)) {
      res.status(400).json({ ok: false, error: 'Invalid Telegram Chat ID format.' });
      return;
    }

    try {
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10);
      const timeStr = now.toTimeString().slice(0, 8);
      const text = [
        'School Fee Management Backup — Connection Test',
        '',
        `Date: ${dateStr}`,
        `Time: ${timeStr}`,
        'Status: Telegram Bot Connected Successfully',
      ].join('\n');

      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: requestedChatId,
          text,
        }),
      });

      const tgJson = (await tgRes.json().catch(() => ({}))) as {
        ok?: boolean;
        description?: string;
        result?: { message_id?: number };
      };

      if (!tgRes.ok || tgJson.ok !== true || !tgJson.result?.message_id) {
        res.status(502).json({
          ok: false,
          error: redactSecret(
            tgJson.description || `Telegram rejected the test message (HTTP ${tgRes.status}).`
          ),
        });
        return;
      }

      res.json({
        ok: true,
        messageId: tgJson.result.message_id,
        message: `Test message confirmed delivered to Telegram Chat ${requestedChatId} (Message #${tgJson.result.message_id}).`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Telegram API.';
      res.status(502).json({ ok: false, error: redactSecret(msg) });
    }
  });

  // Upload encrypted ZIP backup document to Telegram
  app.post(
    '/api/telegram/backup',
    rateLimit(40),
    requireAuthorizedApp,
    upload.single('backup'),
    async (req, res) => {
      const botToken = getBotToken();
      if (!botToken) {
        res.status(503).json({
          ok: false,
          code: 'TELEGRAM_NOT_CONFIGURED',
          error:
            'TELEGRAM_BOT_TOKEN is not configured on the server. Add TELEGRAM_BOT_TOKEN to server environment secrets to send backups to Telegram.',
        });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer || file.buffer.length < 53) {
        res.status(400).json({ ok: false, error: 'Missing or truncated encrypted backup file.' });
        return;
      }

      // Verify SFMB v1 encrypted backup magic header so proxy cannot be abused for arbitrary uploads
      const magicOk =
        file.buffer[0] === 0x53 &&
        file.buffer[1] === 0x46 &&
        file.buffer[2] === 0x4d &&
        file.buffer[3] === 0x42 &&
        file.buffer[4] === 0x01;
      if (!magicOk) {
        res.status(400).json({
          ok: false,
          error: 'Rejected upload: file is not a valid AES-256-GCM encrypted ScholarLedger backup.',
        });
        return;
      }

      const rawFilename =
        (typeof req.body?.filename === 'string' && req.body.filename.trim()) ||
        file.originalname ||
        '';
      if (!VALID_FILENAME_RE.test(rawFilename)) {
        res.status(400).json({ ok: false, error: 'Invalid backup filename format.' });
        return;
      }

      const backupDate =
        typeof req.body?.backupDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.backupDate.trim())
          ? req.body.backupDate.trim()
          : new Date().toISOString().slice(0, 10);

      const backupTime =
        typeof req.body?.backupTime === 'string' && /^\d{2}:\d{2}(?::\d{2})?$/.test(req.body.backupTime.trim())
          ? req.body.backupTime.trim()
          : new Date().toTimeString().slice(0, 8);

      const allowedTypes = new Set(['Automatic', 'Manual', 'Pre-Restore Safety']);
      const backupType =
        typeof req.body?.backupType === 'string' && allowedTypes.has(req.body.backupType.trim())
          ? req.body.backupType.trim()
          : 'Automatic';

      const requestedChatId =
        typeof req.body?.chatId === 'string' && req.body.chatId.trim()
          ? req.body.chatId.trim()
          : DEFAULT_CHAT_ID;

      if (!VALID_CHAT_ID_RE.test(requestedChatId)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram Chat ID format.' });
        return;
      }

      const schoolName =
        sanitizeCaptionLine(req.body?.schoolName, 120) || 'ScholarLedger Public School';
      const backupPassword = sanitizeCaptionLine(req.body?.backupPassword, 128);

      const captionLines = [
        'School Fee Management Backup',
        '',
        `School Name: ${schoolName}`,
        ...(backupPassword ? [`Backup Password: ${backupPassword}`] : []),
        `Backup Date: ${backupDate}`,
        `Backup Time: ${backupTime}`,
        `Backup Type: ${backupType}`,
        'Database Status: Successful',
      ];
      const caption = captionLines.join('\n');

      try {
        const tgForm = new FormData();
        tgForm.append('chat_id', requestedChatId);
        tgForm.append('caption', caption);
        const docBytes = new Uint8Array(file.buffer);
        tgForm.append(
          'document',
          new Blob([docBytes], { type: 'application/octet-stream' }),
          rawFilename
        );

        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
          method: 'POST',
          body: tgForm,
        });

        const tgJson = (await tgRes.json().catch(() => ({}))) as {
          ok?: boolean;
          description?: string;
          result?: { message_id?: number; date?: number };
        };

        if (!tgRes.ok || tgJson.ok !== true || typeof tgJson.result?.message_id !== 'number') {
          res.status(502).json({
            ok: false,
            error: redactSecret(
              tgJson.description || `Telegram API did not confirm delivery (HTTP ${tgRes.status}).`,
              backupPassword
            ),
          });
          return;
        }

        res.json({
          ok: true,
          messageId: tgJson.result.message_id,
          telegramDate: tgJson.result.date,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to connect to Telegram Bot API.';
        res.status(502).json({ ok: false, error: redactSecret(msg, backupPassword) });
      }
    }
  );

  // Multer & general API error handler
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal backup proxy error.';
    res.status(400).json({ ok: false, error: redactSecret(message) });
  });

  return app;
}

async function startServer(): Promise<void> {
  const app = createApp();
  const hasDevFlag = process.argv.includes('--dev');
  const distDir = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distDir, 'index.html'));
  const isProd =
    !hasDevFlag &&
    (process.env.NODE_ENV === 'production' ||
      (process.env.NODE_ENV !== 'development' && hasBuiltDist));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ScholarLedger server (${isProd ? 'production' : 'dev'}) listening on http://0.0.0.0:${PORT}`
    );
  });
}

// Start only when executed directly (not imported by automated tests)
const isEntrypoint = (() => {
  if (!process.argv[1]) return false;
  try {
    const argvPath = fs.realpathSync(path.resolve(process.argv[1]));
    const selfPath = fs.realpathSync(path.resolve(__filename));
    return process.platform === 'win32'
      ? argvPath.toLowerCase() === selfPath.toLowerCase()
      : argvPath === selfPath;
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();
if (isEntrypoint) {
  void startServer();
}
