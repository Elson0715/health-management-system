import fs from 'node:fs';
import path from 'node:path';

function parseEnvFile(filePath) {
  const out = {};
  let text = '';
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    return out;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

export function loadConfig(env = process.env, cwd = process.cwd()) {
  // 仅在直接使用 process.env 时读取 .env，避免测试注入的 env 被本机 .env 污染
  const fileEnv = env === process.env ? parseEnvFile(path.resolve(cwd, '.env')) : {};
  const merged = { ...fileEnv, ...env };
  const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    port: num(merged.PORT, 3000),
    host: merged.HOST || '0.0.0.0',
    dbPath: path.resolve(cwd, merged.DB_PATH || './data/jianji.db'),
    nodeEnv: merged.NODE_ENV || 'development',
    cookieSecure: merged.COOKIE_SECURE === '1' || merged.COOKIE_SECURE === 'true',
    version: '1.0.0',
    llm: {
      apiUrl: merged.LLM_API_URL || '',
      apiKey: merged.LLM_API_KEY || '',
      model: merged.LLM_MODEL || '',
      timeoutMs: num(merged.LLM_TIMEOUT_MS, 4000),
    },
  };
}
