import http from 'node:http';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, getProfile, nowIso } from './db.js';
import { loadConfig } from './config.js';
import * as calc from './calc.js';
import { analyzeDay, macroPercents } from './insights.js';
import { generateLlmSummary } from './llm.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MAX_BODY_BYTES = 64 * 1024;
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const SESSION_TTL_SEC = 30 * 24 * 3600;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(status, code, message, field) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

function sendHtmlFile(res, status, filename, fallbackText) {
  let html = fallbackText || '<!doctype html><meta charset="utf-8"><h1>页面不存在</h1>';
  try {
    html = fs.readFileSync(path.join(PUBLIC_DIR, filename), 'utf8');
  } catch {
    /* 使用兜底文本 */
  }
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(html),
  });
  res.end(html);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        done = true;
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      if (!chunks.length) return resolve({});
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (data === null || typeof data !== 'object' || Array.isArray(data)) {
          return reject(new HttpError(400, 'INVALID_JSON', '请求体必须是 JSON 对象'));
        }
        resolve(data);
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', '请求体不是合法的 JSON'));
      }
    });
    req.on('error', (err) => {
      if (!done) reject(err);
    });
  });
}

function escapeLike(input) {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

// ---------- 输入校验 ----------
function bad(field, message) {
  throw new HttpError(400, 'VALIDATION_ERROR', message, field);
}

function vEmail(body) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) bad('email', '请输入合法的邮箱地址');
  return email;
}

function vPassword(body) {
  const pw = body.password;
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 72 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    bad('password', '密码需为 8–72 位且同时包含字母和数字');
  }
  return pw;
}

function vNum(body, field, min, max, { optional = false, integer = false } = {}) {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return null;
    bad(field, `${field} 不能为空`);
  }
  const n = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof n !== 'number' || !Number.isFinite(n)) bad(field, `${field} 必须是数字`);
  if (integer && !Number.isInteger(n)) bad(field, `${field} 必须是整数`);
  if (n < min || n > max) bad(field, `${field} 需在 ${min}–${max} 之间`);
  return n;
}

function vEnum(value, field, allowed) {
  if (typeof value !== 'string' || !allowed.includes(value)) bad(field, `${field} 取值不合法，可选：${allowed.join(' / ')}`);
  return value;
}

function vDate(value, field = 'date', { optional = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return calc.todayLocalStr();
    bad(field, '日期不能为空');
  }
  if (!calc.isValidDateStr(value)) bad(field, '日期格式需为 YYYY-MM-DD 且为真实日期');
  return value;
}

function emptyNutrients() {
  return { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sodium_mg: 0, sugar_g: 0 };
}

export function createApp(options = {}) {
  const config = {
    ...loadConfig(options.env ?? process.env, options.cwd ?? process.cwd()),
    ...(options.config ?? {}),
  };
  if (options.dbPath) config.dbPath = options.dbPath;

  const db = openDb(config.dbPath);
  const fetchImpl = options.llmFetcher ?? globalThis.fetch;
  const quiet = config.nodeEnv === 'test';
  const routes = [];

  function addRoute(method, pattern, handler, opts = {}) {
    const keys = [];
    const source = `^${pattern.replace(/:[A-Za-z]+/g, (m) => {
      keys.push(m.slice(1));
      return '([^/]+)';
    })}$`;
    routes.push({ method, regex: new RegExp(source), keys, handler, auth: opts.auth !== false });
  }

  function createSession(userId) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = sha256(token);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?,?,?,?)').run(tokenHash, userId, expiresAt, nowIso());
    const cookie = `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}${config.cookieSecure ? '; Secure' : ''}`;
    return cookie;
  }

  function clearSessionCookie() {
    return `sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.cookieSecure ? '; Secure' : ''}`;
  }

  function authFromRequest(req) {
    const token = parseCookies(req.headers.cookie || '').sid;
    if (!token) return null;
    const tokenHash = sha256(token);
    const row = db
      .prepare(
        'SELECT s.token_hash, s.user_id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
      )
      .get(tokenHash, nowIso());
    if (!row) return null;
    return { user: { id: Number(row.user_id), email: row.email }, tokenHash: row.token_hash };
  }

  // ---------- 认证 ----------
  addRoute(
    'POST',
    '/api/auth/register',
    async (ctx) => {
      const email = vEmail(ctx.body);
      const password = vPassword(ctx.body);
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
        throw new HttpError(409, 'EMAIL_EXISTS', '该邮箱已注册，请直接登录');
      }
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(password, salt, 64).toString('hex');
      let userId;
      try {
        const info = db.prepare('INSERT INTO users (email, password_hash, salt, created_at) VALUES (?,?,?,?)').run(email, hash, salt, nowIso());
        userId = Number(info.lastInsertRowid);
      } catch (err) {
        if (String(err?.message || '').includes('UNIQUE')) throw new HttpError(409, 'EMAIL_EXISTS', '该邮箱已注册，请直接登录');
        throw err;
      }
      const cookie = createSession(userId);
      sendJson(ctx.res, 201, { user: { id: userId, email } }, { 'set-cookie': cookie });
    },
    { auth: false },
  );

  addRoute(
    'POST',
    '/api/auth/login',
    async (ctx) => {
      const email = typeof ctx.body.email === 'string' ? ctx.body.email.trim().toLowerCase() : '';
      const password = typeof ctx.body.password === 'string' ? ctx.body.password : '';
      if (!email || !password) throw new HttpError(400, 'VALIDATION_ERROR', '请输入邮箱和密码');
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      let valid = false;
      if (user) {
        const attempt = scryptSync(password, user.salt, 64);
        const stored = Buffer.from(user.password_hash, 'hex');
        valid = stored.length === attempt.length && timingSafeEqual(stored, attempt);
      }
      if (!valid) throw new HttpError(401, 'INVALID_CREDENTIALS', '邮箱或密码错误');
      const cookie = createSession(Number(user.id));
      sendJson(ctx.res, 200, { user: { id: Number(user.id), email: user.email } }, { 'set-cookie': cookie });
    },
    { auth: false },
  );

  addRoute('POST', '/api/auth/logout', async (ctx) => {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(ctx.sessionTokenHash);
    sendJson(ctx.res, 200, { ok: true }, { 'set-cookie': clearSessionCookie() });
  });

  addRoute('GET', '/api/me', async (ctx) => {
    const profile = getProfile(db, ctx.user.id);
    sendJson(ctx.res, 200, { user: ctx.user, profile, metrics: profile ? calc.calcMetrics(profile) : null });
  });

  // ---------- 健康档案 ----------
  addRoute('PUT', '/api/profile', async (ctx) => {
    const b = ctx.body;
    const profile = {
      gender: vEnum(b.gender, 'gender', ['female', 'male']),
      age: vNum(b, 'age', 10, 100, { integer: true }),
      height_cm: vNum(b, 'height_cm', 100, 250),
      weight_kg: vNum(b, 'weight_kg', 25, 300),
      body_fat_pct: vNum(b, 'body_fat_pct', 3, 70, { optional: true }),
      waist_cm: vNum(b, 'waist_cm', 30, 200, { optional: true }),
      activity_level: vEnum(b.activity_level, 'activity_level', Object.keys(calc.ACTIVITY_FACTORS)),
      goal: vEnum(b.goal, 'goal', ['lose', 'keep', 'gain']),
      target_weight_kg: vNum(b, 'target_weight_kg', 25, 300, { optional: true }),
      target_body_fat_pct: vNum(b, 'target_body_fat_pct', 3, 70, { optional: true }),
    };
    const updatedAt = nowIso();
    db.prepare(
      `INSERT INTO profiles (user_id, gender, age, height_cm, weight_kg, body_fat_pct, waist_cm, activity_level, goal, target_weight_kg, target_body_fat_pct, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET gender=excluded.gender, age=excluded.age, height_cm=excluded.height_cm, weight_kg=excluded.weight_kg,
         body_fat_pct=excluded.body_fat_pct, waist_cm=excluded.waist_cm, activity_level=excluded.activity_level, goal=excluded.goal,
         target_weight_kg=excluded.target_weight_kg, target_body_fat_pct=excluded.target_body_fat_pct, updated_at=excluded.updated_at`,
    ).run(
      ctx.user.id, profile.gender, profile.age, profile.height_cm, profile.weight_kg, profile.body_fat_pct, profile.waist_cm,
      profile.activity_level, profile.goal, profile.target_weight_kg, profile.target_body_fat_pct, updatedAt,
    );
    db.prepare(
      `INSERT INTO body_metrics (user_id, log_date, weight_kg, body_fat_pct, created_at) VALUES (?,?,?,?,?)
       ON CONFLICT(user_id, log_date) DO UPDATE SET weight_kg=excluded.weight_kg, body_fat_pct=excluded.body_fat_pct`,
    ).run(ctx.user.id, calc.todayLocalStr(), profile.weight_kg, profile.body_fat_pct, updatedAt);
    sendJson(ctx.res, 200, { profile: { ...profile, updated_at: updatedAt }, metrics: calc.calcMetrics(profile) });
  });

  // ---------- 参考数据检索 ----------
  addRoute('GET', '/api/foods', async (ctx) => {
    const q = (ctx.url.searchParams.get('q') || '').trim().slice(0, 30);
    const rows = q
      ? db.prepare("SELECT * FROM foods WHERE name LIKE ? ESCAPE '\\' ORDER BY id LIMIT 50").all(`%${escapeLike(q)}%`)
      : db.prepare('SELECT * FROM foods ORDER BY id LIMIT 50').all();
    sendJson(ctx.res, 200, { items: rows });
  });

  addRoute('GET', '/api/exercises', async (ctx) => {
    const q = (ctx.url.searchParams.get('q') || '').trim().slice(0, 30);
    const category = ctx.url.searchParams.get('category');
    let rows;
    if (category) {
      vEnum(category, 'category', ['cardio', 'strength', 'sport']);
      rows = q
        ? db.prepare("SELECT * FROM exercises WHERE category = ? AND name LIKE ? ESCAPE '\\' ORDER BY id").all(category, `%${escapeLike(q)}%`)
        : db.prepare('SELECT * FROM exercises WHERE category = ? ORDER BY id').all(category);
    } else {
      rows = q
        ? db.prepare("SELECT * FROM exercises WHERE name LIKE ? ESCAPE '\\' ORDER BY id").all(`%${escapeLike(q)}%`)
        : db.prepare('SELECT * FROM exercises ORDER BY id').all();
    }
    sendJson(ctx.res, 200, { items: rows });
  });

  // ---------- 饮食日志 ----------
  addRoute('POST', '/api/meals', async (ctx) => {
    const date = vDate(ctx.body.date, 'date', { optional: true });
    const meal = vEnum(ctx.body.meal, 'meal', ['breakfast', 'lunch', 'dinner', 'snack']);
    const foodId = vNum(ctx.body, 'foodId', 1, 1e9, { integer: true });
    const grams = vNum(ctx.body, 'grams', 1, 2000);
    const food = db.prepare('SELECT * FROM foods WHERE id = ?').get(foodId);
    if (!food) throw new HttpError(404, 'FOOD_NOT_FOUND', '食物不存在');
    const nutrients = calc.calcFoodNutrients(food, grams);
    const info = db
      .prepare('INSERT INTO meal_logs (user_id, log_date, meal, food_id, grams, created_at) VALUES (?,?,?,?,?,?)')
      .run(ctx.user.id, date, meal, foodId, grams, nowIso());
    sendJson(ctx.res, 201, {
      item: { id: Number(info.lastInsertRowid), date, meal, foodId, foodName: food.name, grams, nutrients },
    });
  });

  addRoute('GET', '/api/meals', async (ctx) => {
    const date = vDate(ctx.url.searchParams.get('date') ?? undefined, 'date', { optional: true });
    const rows = db
      .prepare(
        `SELECT m.id, m.log_date AS date, m.meal, m.food_id AS foodId, f.name AS foodName, m.grams,
                f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fiber_g, f.sodium_mg, f.sugar_g
         FROM meal_logs m JOIN foods f ON f.id = m.food_id
         WHERE m.user_id = ? AND m.log_date = ? ORDER BY m.id`,
      )
      .all(ctx.user.id, date);
    const items = rows.map((r) => ({
      id: Number(r.id), date: r.date, meal: r.meal, foodId: Number(r.foodId), foodName: r.foodName,
      grams: Number(r.grams), nutrients: calc.calcFoodNutrients(r, Number(r.grams)),
    }));
    const totals = emptyNutrients();
    for (const it of items) for (const k of Object.keys(totals)) totals[k] += it.nutrients[k];
    for (const k of Object.keys(totals)) totals[k] = k === 'kcal' ? Math.round(totals[k]) : calc.round1(totals[k]);
    sendJson(ctx.res, 200, { date, items, totals });
  });

  addRoute('DELETE', '/api/meals/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'NOT_FOUND', '记录不存在');
    const info = db.prepare('DELETE FROM meal_logs WHERE id = ? AND user_id = ?').run(id, ctx.user.id);
    if (Number(info.changes) === 0) throw new HttpError(404, 'NOT_FOUND', '记录不存在');
    sendJson(ctx.res, 200, { ok: true });
  });

  // ---------- 运动日志 ----------
  addRoute('POST', '/api/exercise-logs', async (ctx) => {
    const date = vDate(ctx.body.date, 'date', { optional: true });
    const exerciseId = vNum(ctx.body, 'exerciseId', 1, 1e9, { integer: true });
    const minutes = vNum(ctx.body, 'minutes', 1, 600);
    const period = ctx.body.period === undefined || ctx.body.period === '' ? 'any' : vEnum(ctx.body.period, 'period', ['morning', 'afternoon', 'evening', 'any']);
    const profile = getProfile(db, ctx.user.id);
    if (!profile) throw new HttpError(400, 'PROFILE_REQUIRED', '请先完善健康档案（计算运动消耗需要体重）');
    const ex = db.prepare('SELECT * FROM exercises WHERE id = ?').get(exerciseId);
    if (!ex) throw new HttpError(404, 'EXERCISE_NOT_FOUND', '运动项目不存在');
    const kcal = calc.calcExerciseKcal(Number(ex.met), profile.weight_kg, minutes);
    const info = db
      .prepare('INSERT INTO exercise_logs (user_id, log_date, exercise_id, minutes, period, kcal, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(ctx.user.id, date, exerciseId, minutes, period, kcal, nowIso());
    sendJson(ctx.res, 201, {
      item: { id: Number(info.lastInsertRowid), date, exerciseId, exerciseName: ex.name, minutes, period, kcal },
    });
  });

  addRoute('GET', '/api/exercise-logs', async (ctx) => {
    const date = vDate(ctx.url.searchParams.get('date') ?? undefined, 'date', { optional: true });
    const rows = db
      .prepare(
        `SELECT l.id, l.log_date AS date, l.exercise_id AS exerciseId, e.name AS exerciseName, e.category, l.minutes, l.period, l.kcal
         FROM exercise_logs l JOIN exercises e ON e.id = l.exercise_id
         WHERE l.user_id = ? AND l.log_date = ? ORDER BY l.id`,
      )
      .all(ctx.user.id, date);
    const items = rows.map((r) => ({
      id: Number(r.id), date: r.date, exerciseId: Number(r.exerciseId), exerciseName: r.exerciseName,
      category: r.category, minutes: Number(r.minutes), period: r.period, kcal: Number(r.kcal),
    }));
    const total_kcal = items.reduce((s, it) => s + it.kcal, 0);
    const total_minutes = items.reduce((s, it) => s + it.minutes, 0);
    sendJson(ctx.res, 200, { date, items, total_kcal, total_minutes });
  });

  addRoute('DELETE', '/api/exercise-logs/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'NOT_FOUND', '记录不存在');
    const info = db.prepare('DELETE FROM exercise_logs WHERE id = ? AND user_id = ?').run(id, ctx.user.id);
    if (Number(info.changes) === 0) throw new HttpError(404, 'NOT_FOUND', '记录不存在');
    sendJson(ctx.res, 200, { ok: true });
  });

  // ---------- 数据看板聚合 ----------
  addRoute('GET', '/api/dashboard', async (ctx) => {
    const daysParam = Number(ctx.url.searchParams.get('days') ?? 7);
    const days = [7, 30, 90].includes(daysParam) ? daysParam : 7;
    const end = vDate(ctx.url.searchParams.get('date') ?? undefined, 'date', { optional: true });
    const dates = calc.dateRange(end, days);
    const from = dates[0];
    const heatDates = calc.dateRange(end, 28);
    const exFrom = from < heatDates[0] ? from : heatDates[0];

    const profile = getProfile(db, ctx.user.id);
    const metrics = profile ? calc.calcMetrics(profile) : null;

    const mealRows = db
      .prepare(
        `SELECT m.log_date AS date, m.grams AS grams, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fiber_g, f.sodium_mg, f.sugar_g
         FROM meal_logs m JOIN foods f ON f.id = m.food_id
         WHERE m.user_id = ? AND m.log_date >= ? AND m.log_date <= ?`,
      )
      .all(ctx.user.id, from, end);
    const intakeMap = new Map();
    for (const row of mealRows) {
      let agg = intakeMap.get(row.date);
      if (!agg) {
        agg = emptyNutrients();
        intakeMap.set(row.date, agg);
      }
      const n = calc.calcFoodNutrients(row, Number(row.grams));
      for (const k of Object.keys(agg)) agg[k] += n[k];
    }

    const exRows = db
      .prepare('SELECT log_date AS date, minutes, kcal FROM exercise_logs WHERE user_id = ? AND log_date >= ? AND log_date <= ?')
      .all(ctx.user.id, exFrom, end);
    const exMap = new Map();
    for (const row of exRows) {
      let agg = exMap.get(row.date);
      if (!agg) {
        agg = { minutes: 0, kcal: 0 };
        exMap.set(row.date, agg);
      }
      agg.minutes += Number(row.minutes);
      agg.kcal += Number(row.kcal);
    }

    const daily = dates.map((date) => {
      const ti = intakeMap.get(date) || emptyNutrients();
      const te = exMap.get(date) || { minutes: 0, kcal: 0 };
      return {
        date,
        intake_kcal: Math.round(ti.kcal),
        burn_kcal: Math.round(te.kcal),
        exercise_min: Math.round(te.minutes),
        target_kcal: metrics ? metrics.target_intake : null,
      };
    });

    const dayTotals = intakeMap.get(end) || emptyNutrients();
    const dayEx = exMap.get(end) || { minutes: 0, kcal: 0 };
    const dayNutrients = {
      kcal: Math.round(dayTotals.kcal),
      protein_g: calc.round1(dayTotals.protein_g),
      carbs_g: calc.round1(dayTotals.carbs_g),
      fat_g: calc.round1(dayTotals.fat_g),
      fiber_g: calc.round1(dayTotals.fiber_g),
      sodium_mg: calc.round1(dayTotals.sodium_mg),
      sugar_g: calc.round1(dayTotals.sugar_g),
    };
    const pcts = macroPercents(dayNutrients);

    let score = null;
    let score_parts = [];
    let insights;
    if (profile) {
      const analysis = analyzeDay({
        intake_kcal: dayTotals.kcal,
        target_kcal: metrics.target_intake,
        protein_g: dayTotals.protein_g,
        protein_target_g: metrics.protein_target_g,
        fat_pct: pcts.fat_pct,
        sodium_mg: dayTotals.sodium_mg,
        sugar_g: dayTotals.sugar_g,
        fiber_g: dayTotals.fiber_g,
        exercise_min: dayEx.minutes,
      });
      score = analysis.score;
      score_parts = analysis.parts;
      insights = analysis.insights;
    } else {
      insights = [{ level: 'info', text: '完善健康档案后即可生成个性化健康评分与洞察（BMI / BMR / TDEE / 推荐摄入）。' }];
    }

    const llmEnabled = Boolean(config.llm.apiUrl && config.llm.apiKey && config.llm.model);
    let llm = { enabled: llmEnabled, used: false, fallback: false };
    if (profile) {
      const r = await generateLlmSummary(
        {
          date: end,
          goal: profile.goal,
          intake_kcal: dayNutrients.kcal,
          target_kcal: metrics.target_intake,
          burn_kcal: Math.round(dayEx.kcal),
          exercise_min: Math.round(dayEx.minutes),
          protein_g: dayNutrients.protein_g,
          carbs_g: dayNutrients.carbs_g,
          fat_g: dayNutrients.fat_g,
          fiber_g: dayNutrients.fiber_g,
          sodium_mg: dayNutrients.sodium_mg,
          sugar_g: dayNutrients.sugar_g,
          protein_target_g: metrics.protein_target_g,
          score,
        },
        config.llm,
        fetchImpl,
      );
      llm = { enabled: r.enabled, used: r.used, fallback: r.fallback };
      if (r.text) insights = [...insights.slice(0, 5), { level: 'ai', text: r.text }];
    }

    const heatmap = heatDates.map((date) => {
      const m = Math.round(exMap.get(date)?.minutes || 0);
      const level = m >= 60 ? 4 : m >= 30 ? 3 : m >= 15 ? 2 : m > 0 ? 1 : 0;
      return { date, minutes: m, level };
    });

    const body = db
      .prepare('SELECT log_date AS date, weight_kg, body_fat_pct FROM body_metrics WHERE user_id = ? AND log_date <= ? ORDER BY log_date DESC LIMIT 90')
      .all(ctx.user.id, end)
      .reverse()
      .map((r) => ({ date: r.date, weight_kg: Number(r.weight_kg), body_fat_pct: r.body_fat_pct === null ? null : Number(r.body_fat_pct) }));

    const totals = {
      intake_kcal: daily.reduce((s, d) => s + d.intake_kcal, 0),
      burn_kcal: daily.reduce((s, d) => s + d.burn_kcal, 0),
      exercise_min: daily.reduce((s, d) => s + d.exercise_min, 0),
      logged_days: daily.filter((d) => d.intake_kcal > 0).length,
    };

    sendJson(ctx.res, 200, {
      range: { days, from, to: end },
      metrics,
      profile: profile
        ? {
            gender: profile.gender, age: profile.age, height_cm: profile.height_cm, weight_kg: profile.weight_kg,
            body_fat_pct: profile.body_fat_pct, waist_cm: profile.waist_cm, activity_level: profile.activity_level,
            goal: profile.goal, target_weight_kg: profile.target_weight_kg, target_body_fat_pct: profile.target_body_fat_pct,
          }
        : null,
      daily,
      totals,
      day: {
        date: end,
        intake_kcal: dayNutrients.kcal,
        burn_kcal: Math.round(dayEx.kcal),
        target_kcal: metrics ? metrics.target_intake : null,
        exercise_min: Math.round(dayEx.minutes),
        macros: {
          protein_g: dayNutrients.protein_g, carbs_g: dayNutrients.carbs_g, fat_g: dayNutrients.fat_g,
          protein_pct: pcts.protein_pct, carbs_pct: pcts.carbs_pct, fat_pct: pcts.fat_pct,
        },
        nutrients: {
          sodium_mg: dayNutrients.sodium_mg, sugar_g: dayNutrients.sugar_g, fiber_g: dayNutrients.fiber_g, protein_g: dayNutrients.protein_g,
        },
        limits: {
          sodium_mg: calc.SODIUM_LIMIT_MG, sugar_g: calc.SUGAR_LIMIT_G, sugar_ideal_g: calc.SUGAR_IDEAL_G,
          fiber_g: calc.FIBER_TARGET_G, protein_target_g: metrics ? metrics.protein_target_g : null,
          target_kcal: metrics ? metrics.target_intake : null,
        },
        score,
        score_parts,
      },
      heatmap,
      body,
      insights,
      llm,
    });
  });

  // ---------- 静态资源 ----------
  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendHtmlFile(res, 404, '404.html', '<!doctype html><meta charset="utf-8"><h1>404 页面不存在</h1>');
      return;
    }
    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(PUBLIC_DIR, rel);
    if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
      sendHtmlFile(res, 404, '404.html', '<!doctype html><meta charset="utf-8"><h1>404 页面不存在</h1>');
      return;
    }
    let stat = null;
    try {
      stat = fs.statSync(filePath);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      sendHtmlFile(res, 404, '404.html', '<!doctype html><meta charset="utf-8"><h1>404 页面不存在</h1>');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const buf = fs.readFileSync(filePath);
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': buf.length,
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : buf);
  }

  // ---------- 主请求处理 ----------
  const server = http.createServer((req, res) => {
    const start = performance.now();
    const requestId = randomUUID().slice(0, 8);
    let pathname = '/';
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      pathname = '/__bad_request__';
    }
    let userIdForLog = null;

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    res.on('finish', () => {
      if (quiet) return;
      const line = {
        time: new Date().toISOString(),
        level: res.statusCode >= 500 ? 'error' : 'info',
        request_id: requestId,
        method: req.method,
        path: pathname,
        status: res.statusCode,
        duration_ms: Math.round(performance.now() - start),
        user_id: userIdForLog,
      };
      console.log(JSON.stringify(line));
    });

    (async () => {
      try {
        if (pathname === '__bad_request__' || pathname === '/__bad_request__') throw new HttpError(400, 'BAD_REQUEST', '请求路径不合法');

        // 健康检查
        if (pathname === '/health' && req.method === 'GET') {
          try {
            db.prepare('SELECT 1 AS ok').get();
            sendJson(res, 200, {
              status: 'ok',
              db: 'ok',
              version: config.version,
              uptime_s: Math.round(process.uptime()),
              time: new Date().toISOString(),
            });
          } catch {
            sendJson(res, 503, { status: 'error', db: 'error', version: config.version, time: new Date().toISOString() });
          }
          return;
        }

        if (!pathname.startsWith('/api/')) {
          serveStatic(req, res, pathname);
          return;
        }

        // API 路由分发
        const url = new URL(req.url, 'http://localhost');
        const auth = authFromRequest(req);
        if (auth) userIdForLog = auth.user.id;

        let matched = null;
        let pathMatched = false;
        for (const r of routes) {
          const m = r.regex.exec(pathname);
          if (!m) continue;
          pathMatched = true;
          if (r.method === req.method) {
            matched = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])) };
            break;
          }
        }
        if (!matched) {
          if (pathMatched) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '不支持的请求方法');
          throw new HttpError(404, 'NOT_FOUND', '接口不存在');
        }
        if (matched.r.auth && !auth) throw new HttpError(401, 'UNAUTHORIZED', '请先登录');
        let body = {};
        if (['POST', 'PUT', 'PATCH'].includes(req.method)) body = await readJson(req);
        const ctx = {
          req, res, url, params: matched.params, body,
          user: auth ? auth.user : null,
          sessionTokenHash: auth ? auth.tokenHash : null,
          config, db, requestId,
        };
        await matched.r.handler(ctx);
      } catch (err) {
        if (res.headersSent) {
          try {
            res.end();
          } catch {
            /* ignore */
          }
          return;
        }
        if (pathname.startsWith('/api/') || pathname === '/health') {
          if (err instanceof HttpError) {
            const payload = { error: { code: err.code, message: err.message } };
            if (err.field) payload.error.field = err.field;
            sendJson(res, err.status, payload);
          } else {
            console.error(`[error] request_id=${requestId} ${err?.stack || err}`);
            sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务器内部错误，请稍后重试' } });
          }
        } else if (err instanceof HttpError) {
          sendHtmlFile(res, err.status, '404.html', '<!doctype html><meta charset="utf-8"><h1>页面不存在</h1>');
        } else {
          console.error(`[error] request_id=${requestId} ${err?.stack || err}`);
          sendHtmlFile(res, 500, '500.html', '<!doctype html><meta charset="utf-8"><h1>服务暂时不可用</h1>');
        }
      }
    })();
  });

  return {
    server,
    db,
    config,
    close() {
      try {
        db.close();
      } catch {
        /* ignore */
      }
    },
  };
}
