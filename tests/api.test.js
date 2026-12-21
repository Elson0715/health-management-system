import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, api, registerUser, uniqueEmail, DEMO_PROFILE } from './helpers.js';
import { todayLocalStr } from '../src/calc.js';

let t;
before(async () => {
  t = await startTestApp();
});
after(async () => {
  await t.stop();
});

test('T1 健康检查与统一 404：/health 返回 ok，未知 API 返回 JSON 404', async () => {
  const h = await api(t.base, '/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.status, 'ok');
  assert.equal(h.json.db, 'ok');
  const miss = await api(t.base, '/api/not-exist');
  assert.equal(miss.status, 404);
  assert.equal(miss.json.error.code, 'NOT_FOUND');
  const home = await fetch(`${t.base}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /健迹/);
  const page404 = await fetch(`${t.base}/no-such-page`);
  assert.equal(page404.status, 404);
  assert.match(await page404.text(), /404/);
});

test('T3 注册 / 登录 / 登出与会话校验', async () => {
  const email = uniqueEmail('auth');
  const reg = await registerUser(t.base, email);
  assert.equal(reg.status, 201);
  assert.ok(reg.cookie && reg.cookie.startsWith('sid='));
  assert.match(reg.setCookie, /HttpOnly/);
  assert.equal(reg.json.user.email, email);

  const dup = await api(t.base, '/api/auth/register', { method: 'POST', body: { email, password: 'Passw0rd123' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error.code, 'EMAIL_EXISTS');

  const weak = await api(t.base, '/api/auth/register', { method: 'POST', body: { email: uniqueEmail('weak'), password: '123' } });
  assert.equal(weak.status, 400);
  assert.equal(weak.json.error.code, 'VALIDATION_ERROR');
  assert.equal(weak.json.error.field, 'password');

  const me1 = await api(t.base, '/api/me', { cookie: reg.cookie });
  assert.equal(me1.status, 200);
  assert.equal(me1.json.user.email, email);

  const noCookie = await api(t.base, '/api/me');
  assert.equal(noCookie.status, 401);
  assert.equal(noCookie.json.error.code, 'UNAUTHORIZED');

  const out = await api(t.base, '/api/auth/logout', { method: 'POST', cookie: reg.cookie });
  assert.equal(out.status, 200);
  const meAfterOut = await api(t.base, '/api/me', { cookie: reg.cookie });
  assert.equal(meAfterOut.status, 401);

  const wrong = await api(t.base, '/api/auth/login', { method: 'POST', body: { email, password: 'WrongPass1' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.error.code, 'INVALID_CREDENTIALS');

  const login = await api(t.base, '/api/auth/login', { method: 'POST', body: { email, password: 'Passw0rd123' } });
  assert.equal(login.status, 200);
  assert.ok(login.cookie);
  const me2 = await api(t.base, '/api/me', { cookie: login.cookie });
  assert.equal(me2.status, 200);
  assert.equal(me2.json.profile, null);
  assert.equal(me2.json.metrics, null);
});

test('T4 健康档案：BMR/TDEE/推荐摄入计算与非法输入校验', async () => {
  const u = await registerUser(t.base, uniqueEmail('profile'));
  const put = await api(t.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: DEMO_PROFILE });
  assert.equal(put.status, 200);
  assert.equal(put.json.metrics.bmi, 25.2);
  assert.equal(put.json.metrics.bmr, 1792.5);
  assert.equal(put.json.metrics.tdee, 2778.4);
  assert.equal(put.json.metrics.target_intake, 2378);
  assert.equal(put.json.metrics.protein_target_g, 96);

  const me = await api(t.base, '/api/me', { cookie: u.cookie });
  assert.equal(me.json.profile.gender, 'male');
  assert.equal(me.json.metrics.target_intake, 2378);

  const invalid = await api(t.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: { ...DEMO_PROFILE, height_cm: 50 } });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error.code, 'VALIDATION_ERROR');
  assert.equal(invalid.json.error.field, 'height_cm');

  const badEnum = await api(t.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: { ...DEMO_PROFILE, goal: 'bulk' } });
  assert.equal(badEnum.status, 400);
});

test('T5 饮食日志：食物检索、营养换算、合计与参数校验', async () => {
  const u = await registerUser(t.base, uniqueEmail('meal'));
  const foods = await api(t.base, `/api/foods?q=${encodeURIComponent('米饭')}`, { cookie: u.cookie });
  assert.equal(foods.status, 200);
  assert.ok(foods.json.items.length >= 1);
  const rice = foods.json.items[0];
  assert.equal(rice.kcal, 116);

  const day = '2026-12-18';
  const m1 = await api(t.base, '/api/meals', { method: 'POST', cookie: u.cookie, body: { date: day, meal: 'lunch', foodId: rice.id, grams: 100 } });
  assert.equal(m1.status, 201);
  assert.equal(m1.json.item.nutrients.kcal, 116);
  assert.equal(m1.json.item.nutrients.protein_g, 2.6);

  const m2 = await api(t.base, '/api/meals', { method: 'POST', cookie: u.cookie, body: { date: day, meal: 'dinner', foodId: rice.id, grams: 200 } });
  assert.equal(m2.status, 201);
  assert.equal(m2.json.item.nutrients.kcal, 232);

  const list = await api(t.base, `/api/meals?date=${day}`, { cookie: u.cookie });
  assert.equal(list.status, 200);
  assert.equal(list.json.items.length, 2);
  assert.equal(list.json.totals.kcal, 348);
  assert.equal(list.json.totals.protein_g, 7.8);

  const badGrams = await api(t.base, '/api/meals', { method: 'POST', cookie: u.cookie, body: { date: day, meal: 'lunch', foodId: rice.id, grams: 0 } });
  assert.equal(badGrams.status, 400);
  assert.equal(badGrams.json.error.field, 'grams');

  const badDate = await api(t.base, '/api/meals', { method: 'POST', cookie: u.cookie, body: { date: '2026-02-30', meal: 'lunch', foodId: rice.id, grams: 100 } });
  assert.equal(badDate.status, 400);

  const badFood = await api(t.base, '/api/meals', { method: 'POST', cookie: u.cookie, body: { date: day, meal: 'lunch', foodId: 99999, grams: 100 } });
  assert.equal(badFood.status, 404);
  assert.equal(badFood.json.error.code, 'FOOD_NOT_FOUND');
});

test('T6 运动日志：MET 消耗计算、无档案拦截与删除', async () => {
  const u = await registerUser(t.base, uniqueEmail('ex'));
  const exercises = await api(t.base, `/api/exercises?q=${encodeURIComponent('慢跑')}`, { cookie: u.cookie });
  assert.equal(exercises.status, 200);
  const jog = exercises.json.items.find((e) => e.name.includes('慢跑'));
  assert.ok(jog);
  assert.equal(jog.met, 8.0);

  const noProfile = await api(t.base, '/api/exercise-logs', { method: 'POST', cookie: u.cookie, body: { date: '2026-12-18', exerciseId: jog.id, minutes: 30 } });
  assert.equal(noProfile.status, 400);
  assert.equal(noProfile.json.error.code, 'PROFILE_REQUIRED');

  await api(t.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: DEMO_PROFILE });
  const add = await api(t.base, '/api/exercise-logs', { method: 'POST', cookie: u.cookie, body: { date: '2026-12-18', exerciseId: jog.id, minutes: 30, period: 'evening' } });
  assert.equal(add.status, 201);
  assert.equal(add.json.item.kcal, 320);

  const list = await api(t.base, '/api/exercise-logs?date=2026-12-18', { cookie: u.cookie });
  assert.equal(list.json.items.length, 1);
  assert.equal(list.json.total_kcal, 320);
  assert.equal(list.json.total_minutes, 30);

  const del = await api(t.base, `/api/exercise-logs/${add.json.item.id}`, { method: 'DELETE', cookie: u.cookie });
  assert.equal(del.status, 200);
  const after = await api(t.base, '/api/exercise-logs?date=2026-12-18', { cookie: u.cookie });
  assert.equal(after.json.items.length, 0);
});

test('T7 数据隔离：他人列表不可见、越权删除返回 404 且原数据仍在', async () => {
  const a = await registerUser(t.base, uniqueEmail('isoA'));
  const b = await registerUser(t.base, uniqueEmail('isoB'));
  await api(t.base, '/api/profile', { method: 'PUT', cookie: a.cookie, body: DEMO_PROFILE });
  const foods = await api(t.base, `/api/foods?q=${encodeURIComponent('米饭')}`, { cookie: a.cookie });
  const rice = foods.json.items[0];
  const exercises = await api(t.base, `/api/exercises?q=${encodeURIComponent('慢跑')}`, { cookie: a.cookie });
  const jog = exercises.json.items[0];
  const day = '2026-12-19';

  const mealA = await api(t.base, '/api/meals', { method: 'POST', cookie: a.cookie, body: { date: day, meal: 'lunch', foodId: rice.id, grams: 150 } });
  const exA = await api(t.base, '/api/exercise-logs', { method: 'POST', cookie: a.cookie, body: { date: day, exerciseId: jog.id, minutes: 30 } });
  assert.equal(mealA.status, 201);
  assert.equal(exA.status, 201);

  const bMeals = await api(t.base, `/api/meals?date=${day}`, { cookie: b.cookie });
  assert.equal(bMeals.json.items.length, 0);
  const bEx = await api(t.base, `/api/exercise-logs?date=${day}`, { cookie: b.cookie });
  assert.equal(bEx.json.items.length, 0);

  const delMeal = await api(t.base, `/api/meals/${mealA.json.item.id}`, { method: 'DELETE', cookie: b.cookie });
  assert.equal(delMeal.status, 404, 'B 删除 A 的饮食记录必须返回 404');
  const delEx = await api(t.base, `/api/exercise-logs/${exA.json.item.id}`, { method: 'DELETE', cookie: b.cookie });
  assert.equal(delEx.status, 404, 'B 删除 A 的运动记录必须返回 404');

  const aMeals = await api(t.base, `/api/meals?date=${day}`, { cookie: a.cookie });
  assert.equal(aMeals.json.items.length, 1, 'A 的饮食记录必须仍然存在');
  const aEx = await api(t.base, `/api/exercise-logs?date=${day}`, { cookie: a.cookie });
  assert.equal(aEx.json.items.length, 1, 'A 的运动记录必须仍然存在');

  const bDash = await api(t.base, `/api/dashboard?days=7&date=${day}`, { cookie: b.cookie });
  assert.equal(bDash.json.totals.intake_kcal, 0);
  assert.equal(bDash.json.totals.burn_kcal, 0);
});

test('T8 看板聚合、评分与规则洞察（钠超标触发对应建议）', async () => {
  const u = await registerUser(t.base, uniqueEmail('dash'));
  await api(t.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: DEMO_PROFILE });
  // 用「今天」而不是写死日期：PUT /api/profile 写入的身体指标日期是当天，
  // 写死过去日期会导致 body 趋势区间（截至 end）查不到当天指标而误报失败。
  const day = todayLocalStr();
  const all = await api(t.base, '/api/foods', { cookie: u.cookie });
  const byName = (name) => all.json.items.find((f) => f.name === name);
  const foods = [['rice', '米饭', 200, 'lunch'], ['noodle', '方便面', 100, 'dinner'], ['chicken', '炸鸡', 100, 'dinner'], ['chips', '薯片', 100, 'snack']];
  for (const [, name, grams, meal] of foods) {
    const r = await api(t.base, '/api/meals', { method: 'POST', cookie: u.cookie, body: { date: day, meal, foodId: byName(name).id, grams } });
    assert.equal(r.status, 201);
  }
  const dash = await api(t.base, `/api/dashboard?days=7&date=${day}`, { cookie: u.cookie });
  assert.equal(dash.status, 200);
  const d = dash.json;
  assert.equal(d.range.days, 7);
  assert.equal(d.daily.length, 7);
  assert.equal(d.daily[6].date, day);
  assert.equal(d.daily[6].intake_kcal, 1519);
  assert.equal(d.daily[6].target_kcal, 2378);
  assert.equal(d.day.intake_kcal, 1519);
  assert.equal(Math.round(d.day.nutrients.sodium_mg), 2264);
  assert.equal(d.day.nutrients.fiber_g, 7.1);
  const pctSum = d.day.macros.protein_pct + d.day.macros.carbs_pct + d.day.macros.fat_pct;
  assert.ok(Math.abs(pctSum - 100) <= 0.3, `供能占比之和应约等于 100，实际 ${pctSum}`);
  assert.ok(d.day.score >= 0 && d.day.score <= 100, '评分应在 0–100');
  assert.equal(d.day.score_parts.reduce((s, p) => s + p.score, 0), d.day.score);
  assert.ok(d.insights.some((i) => i.level === 'warn' && i.text.includes('钠')), '钠超标应产生含「钠」的警告');
  assert.equal(d.insights.some((i) => i.text.includes('尚未记录饮食')), false);
  assert.equal(d.heatmap.length, 28);
  assert.ok(d.body.length >= 1);
  assert.equal(d.llm.enabled, false);
  assert.equal(d.llm.used, false);

  const dashInvalidDays = await api(t.base, `/api/dashboard?days=365&date=${day}`, { cookie: u.cookie });
  assert.equal(dashInvalidDays.json.range.days, 7, 'days 非 7/30/90 时回退为 7');
});

test('T8 看板：没有健康档案时 score 为空并提示完善档案', async () => {
  const u = await registerUser(t.base, uniqueEmail('noprof'));
  const dash = await api(t.base, '/api/dashboard?days=7', { cookie: u.cookie });
  assert.equal(dash.status, 200);
  assert.equal(dash.json.metrics, null);
  assert.equal(dash.json.day.score, null);
  assert.ok(dash.json.insights[0].text.includes('健康档案'));
});

test('T8 大模型摘要：出错 / 超时时自动降级为规则洞察', async () => {
  const failApp = await startTestApp(
    { LLM_API_URL: 'https://llm.example.test/v1/chat/completions', LLM_API_KEY: 'k-test', LLM_MODEL: 'm-test', LLM_TIMEOUT_MS: '60' },
    { llmFetcher: () => new Promise((_, reject) => setTimeout(() => reject(new Error('ECONNREFUSED')), 5)) },
  );
  try {
    const u = await registerUser(failApp.base, uniqueEmail('llmfail'));
    await api(failApp.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: DEMO_PROFILE });
    const dash = await api(failApp.base, '/api/dashboard?days=7', { cookie: u.cookie });
    assert.equal(dash.status, 200);
    assert.equal(dash.json.llm.enabled, true);
    assert.equal(dash.json.llm.used, false);
    assert.equal(dash.json.llm.fallback, true);
    assert.ok(dash.json.insights.some((i) => i.level === 'info' && i.text.includes('尚未记录饮食')));
  } finally {
    await failApp.stop();
  }
});

test('T8 大模型摘要：超时（Abort）同样降级，不阻塞接口', async () => {
  const hangApp = await startTestApp(
    { LLM_API_URL: 'https://llm.example.test/v1/chat/completions', LLM_API_KEY: 'k-test', LLM_MODEL: 'm-test', LLM_TIMEOUT_MS: '50' },
    {
      llmFetcher: (url, opts) =>
        new Promise((_, reject) => {
          opts.signal.addEventListener('abort', () => {
            const err = new Error('This operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    },
  );
  try {
    const u = await registerUser(hangApp.base, uniqueEmail('llmtimeout'));
    await api(hangApp.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: DEMO_PROFILE });
    const started = Date.now();
    const dash = await api(hangApp.base, '/api/dashboard?days=7', { cookie: u.cookie });
    const elapsed = Date.now() - started;
    assert.equal(dash.status, 200);
    assert.equal(dash.json.llm.fallback, true);
    assert.ok(elapsed < 2000, `超时应在配置时长附近返回，实际 ${elapsed} ms`);
  } finally {
    await hangApp.stop();
  }
});

test('T8 大模型摘要：成功时追加 AI 洞察', async () => {
  const okApp = await startTestApp(
    { LLM_API_URL: 'https://llm.example.test/v1/chat/completions', LLM_API_KEY: 'k-test', LLM_MODEL: 'm-test' },
    {
      llmFetcher: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'AI 摘要：今日蛋白质略低，晚餐加一份鸡胸肉。' } }] }),
      }),
    },
  );
  try {
    const u = await registerUser(okApp.base, uniqueEmail('llmok'));
    await api(okApp.base, '/api/profile', { method: 'PUT', cookie: u.cookie, body: DEMO_PROFILE });
    const dash = await api(okApp.base, '/api/dashboard?days=7', { cookie: u.cookie });
    assert.equal(dash.status, 200);
    assert.equal(dash.json.llm.used, true);
    assert.equal(dash.json.llm.fallback, false);
    assert.ok(dash.json.insights.some((i) => i.level === 'ai' && i.text.includes('鸡胸肉')));
  } finally {
    await okApp.stop();
  }
});
