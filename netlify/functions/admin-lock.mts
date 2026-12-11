import crypto from 'crypto';

const SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 hours
const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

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

function getSessionSecret(): string {
  if (process.env.ADMIN_SESSION_SECRET) {
    return process.env.ADMIN_SESSION_SECRET;
  }
  const envCreds = getEnvCredentials();
  if (envCreds) {
    return crypto
      .createHmac('sha256', 'colour-games-admin-session-key')
      .update(`${envCreds.username}:${envCreds.password}`)
      .digest('hex');
  }
  return FALLBACK_SECRET;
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
    .createHmac('sha256', getSessionSecret())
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
    .createHmac('sha256', getSessionSecret())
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
  const authHeader = req.headers.get('authorization');
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return undefined;
  }
  return authHeader.slice(7).trim();
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const pathname = url.pathname.replace(/\/+$/, '');

  if (req.method === 'GET' && pathname.endsWith('/status')) {
    const envCreds = getEnvCredentials();
    const mode = envCreds ? 'env' : claimedAdmin ? 'claimed' : 'setup';
    const unlocked = verifyAdminToken(extractBearerToken(req));
    return jsonResponse({ mode, unlocked });
  }

  if (req.method === 'POST' && pathname.endsWith('/claim')) {
    if (getEnvCredentials() || claimedAdmin) {
      return jsonResponse({ error: 'Admin credentials are already configured.' }, 409);
    }

    let body: { username?: unknown; password?: unknown } = {};
    try {
      body = (await req.json()) as { username?: unknown; password?: unknown };
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }

    if (typeof body.username !== 'string' || typeof body.password !== 'string') {
      return jsonResponse({ error: 'Username and password are required.' }, 400);
    }

    const username = body.username.trim().toLowerCase().replace(/^@+/, '');
    if (username.length < 2 || username.length > 64) {
      return jsonResponse({ error: 'Username must be between 2 and 64 characters.' }, 400);
    }
    if (body.password.length < 4 || body.password.length > 128) {
      return jsonResponse({ error: 'Password must be between 4 and 128 characters.' }, 400);
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = crypto.scryptSync(body.password, salt, 64).toString('hex');
    claimedAdmin = { username, salt, hashHex };

    const token = signAdminToken(username);
    return jsonResponse({ ok: true, token }, 201);
  }

  if (req.method === 'POST' && pathname.endsWith('/verify')) {
    let body: { username?: unknown; password?: unknown } = {};
    try {
      body = (await req.json()) as { username?: unknown; password?: unknown };
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }

    if (typeof body.username !== 'string' || typeof body.password !== 'string') {
      return jsonResponse({ error: 'Username and password are required.' }, 400);
    }

    const username = body.username.trim().toLowerCase().replace(/^@+/, '');
    const envCreds = getEnvCredentials();

    if (envCreds) {
      const userOk = timingSafeStringEqual(username, envCreds.username);
      const passOk = timingSafeStringEqual(body.password, envCreds.password);
      if (!userOk || !passOk) {
        return jsonResponse({ error: 'Invalid username or password.' }, 401);
      }
      const token = signAdminToken(envCreds.username);
      return jsonResponse({ ok: true, token });
    }

    if (!claimedAdmin) {
      return jsonResponse({ error: 'Admin credentials have not been set up yet.' }, 409);
    }

    const userOk = timingSafeStringEqual(username, claimedAdmin.username);
    const derived = crypto.scryptSync(body.password, claimedAdmin.salt, 64);
    const stored = Buffer.from(claimedAdmin.hashHex, 'hex');
    const passOk = derived.length === stored.length && crypto.timingSafeEqual(derived, stored);

    if (!userOk || !passOk) {
      return jsonResponse({ error: 'Invalid username or password.' }, 401);
    }

    const token = signAdminToken(claimedAdmin.username);
    return jsonResponse({ ok: true, token });
  }

  if (req.method === 'POST' && pathname.endsWith('/logout')) {
    const token = extractBearerToken(req);
    if (token) {
      revokedTokens.add(token);
    }
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: 'Not found' }, 404);
};
