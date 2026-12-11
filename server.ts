import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours
const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface ClaimedAdminRecord {
  username: string;
  salt: string;
  hashHex: string;
}

let claimedAdmin: ClaimedAdminRecord | null = null;
const revokedTokens = new Set<string>();

function getEnvCredentials(): { username: string; password: string } | null {
  const username = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (username && password) {
    return { username, password };
  }
  return null;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signAdminToken(username: string): string {
  const payload = {
    sub: username,
    jti: crypto.randomBytes(12).toString('hex'),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string | undefined): boolean {
  if (!token || revokedTokens.has(token)) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      exp?: number;
    };
    return typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return undefined;
  }
  return authHeader.slice(7).trim();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/admin-lock/status', (req: Request, res: Response) => {
    const envCreds = getEnvCredentials();
    const mode = envCreds ? 'env' : claimedAdmin ? 'claimed' : 'setup';
    const token = extractBearerToken(req);
    const unlocked = verifyAdminToken(token);
    res.json({ mode, unlocked });
  });

  app.post('/api/admin-lock/claim', (req: Request, res: Response) => {
    if (getEnvCredentials() || claimedAdmin) {
      res.status(409).json({ error: 'Admin credentials are already configured.' });
      return;
    }

    const rawUsername = req.body?.username;
    const rawPassword = req.body?.password;
    if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const username = rawUsername.trim().toLowerCase().replace(/^@+/, '');
    if (username.length < 2 || username.length > 64) {
      res.status(400).json({ error: 'Username must be between 2 and 64 characters.' });
      return;
    }
    if (rawPassword.length < 4 || rawPassword.length > 128) {
      res.status(400).json({ error: 'Password must be between 4 and 128 characters.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
    claimedAdmin = { username, salt, hashHex };

    const token = signAdminToken(username);
    res.status(201).json({ ok: true, token });
  });

  app.post('/api/admin-lock/verify', (req: Request, res: Response) => {
    const rawUsername = req.body?.username;
    const rawPassword = req.body?.password;
    if (typeof rawUsername !== 'string' || typeof rawPassword !== 'string') {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const username = rawUsername.trim().toLowerCase().replace(/^@+/, '');
    const envCreds = getEnvCredentials();

    if (envCreds) {
      const userOk = timingSafeStringEqual(username, envCreds.username);
      const passOk = timingSafeStringEqual(rawPassword, envCreds.password);
      if (!userOk || !passOk) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }
      const token = signAdminToken(envCreds.username);
      res.json({ ok: true, token });
      return;
    }

    if (!claimedAdmin) {
      res.status(409).json({ error: 'Admin credentials have not been set up yet.' });
      return;
    }

    const userOk = timingSafeStringEqual(username, claimedAdmin.username);
    const derived = crypto.scryptSync(rawPassword, claimedAdmin.salt, 64);
    const stored = Buffer.from(claimedAdmin.hashHex, 'hex');
    const passOk = derived.length === stored.length && crypto.timingSafeEqual(derived, stored);

    if (!userOk || !passOk) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    const token = signAdminToken(claimedAdmin.username);
    res.json({ ok: true, token });
  });

  app.post('/api/admin-lock/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      revokedTokens.add(token);
    }
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
