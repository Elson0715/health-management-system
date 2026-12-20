import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

export const DEMO_PROFILE = {
  gender: 'male', age: 25, height_cm: 178, weight_kg: 80, body_fat_pct: 18, waist_cm: 80,
  activity_level: 'moderate', goal: 'lose', target_weight_kg: 74, target_body_fat_pct: 15,
};

export async function startTestApp(envOverrides = {}, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jianji-test-'));
  const dbPath = path.join(dir, 'test.db');
  const app = createApp({
    dbPath,
    env: { NODE_ENV: 'test', ...envOverrides },
    llmFetcher: options.llmFetcher,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  return {
    app,
    base: `http://127.0.0.1:${port}`,
    async stop() {
      await new Promise((resolve) => app.server.close(resolve));
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function api(base, apiPath, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await fetch(base + apiPath, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, json, text, setCookie, cookie: setCookie ? setCookie.split(';')[0] : null };
}

export async function registerUser(base, email, password = 'Passw0rd123') {
  const r = await api(base, '/api/auth/register', { method: 'POST', body: { email, password } });
  return { ...r, user: r.json?.user };
}

let counter = 0;
export function uniqueEmail(prefix = 'u') {
  counter += 1;
  return `${prefix}${counter}_${Date.now()}@example.com`;
}
