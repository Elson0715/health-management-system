import { esc, scoreRing, calorieChart, macroDonut, bodyChart } from './charts.js';

const $ = (id) => document.getElementById(id);
const MEAL_LABELS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
const PERIOD_LABELS = { morning: '上午', afternoon: '下午', evening: '晚上 / 睡前', any: '不限' };
const CATEGORY_LABELS = { cardio: '有氧运动', strength: '力量训练', sport: '球类与身心' };
const GOAL_LABELS = { lose: '减脂', keep: '维持体重', gain: '增肌' };
const GOAL_DELTA_TEXT = { lose: '缺口 400 kcal', keep: '收支平衡', gain: '盈余 250 kcal' };

const state = {
  mode: 'login',
  me: null,
  profile: null,
  metrics: null,
  allFoods: [],
  exercises: [],
  dashboard: null,
};

function todayStr() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function fmt(n) {
  if (n === null || n === undefined) return '—';
  return String(Math.round(Number(n) * 10) / 10);
}

let toastTimer = null;
function toast(message, isError = false) {
  const el = $('toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function showError(el, message) {
  el.textContent = message;
  el.hidden = false;
}
function hideError(el) {
  el.textContent = '';
  el.hidden = true;
}

async function api(path, options = {}) {
  const init = { method: options.method || 'GET', credentials: 'same-origin', headers: {} };
  if (options.body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    const err = new Error(data?.error?.message || `请求失败（${res.status}）`);
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data;
}

// ---------- 登录 / 注册 ----------
function showAuth() {
  $('auth-view').hidden = false;
  $('app-view').hidden = true;
  hideError($('auth-error'));
}

function setAuthMode(mode) {
  state.mode = mode;
  $('tab-login').classList.toggle('active', mode === 'login');
  $('tab-register').classList.toggle('active', mode === 'register');
  $('auth-submit').textContent = mode === 'login' ? '登录' : '注册并进入';
  $('auth-password').setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
  hideError($('auth-error'));
}

async function enterApp() {
  $('auth-view').hidden = true;
  $('app-view').hidden = false;
  $('user-email').textContent = state.me?.email || '';
  switchTab('dashboard');
  await refreshAll();
}

async function refreshAll() {
  const [me, foods, exercises] = await Promise.all([api('/api/me'), api('/api/foods'), api('/api/exercises')]);
  state.profile = me.profile;
  state.metrics = me.metrics;
  state.allFoods = foods.items;
  state.exercises = exercises.items;
  fillProfileForm();
  renderMetrics();
  fillFoodSelect(state.allFoods);
  fillExerciseSelect();
  await Promise.all([loadDashboard(), loadMeals(), loadExercise()]);
}

// ---------- 标签切换 ----------
function switchTab(name) {
  document.querySelectorAll('#main-tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  if (name === 'dashboard') loadDashboard();
  if (name === 'meals') loadMeals();
  if (name === 'exercise') loadExercise();
}

// ---------- 看板 ----------
async function loadDashboard() {
  if (!state.me) return;
  const days = Number($('range-select').value) || 7;
  try {
    const d = await api(`/api/dashboard?days=${days}`);
    state.dashboard = d;
    renderDashboard(d);
  } catch (err) {
    toast(err.message, true);
  }
}

function renderDashboard(d) {
  const day = d.day;
  const m = d.metrics;
  $('dash-empty').hidden = Boolean(m);
  $('dash-subtitle').textContent = m
    ? `${d.range.from} 至 ${d.range.to} · 每日目标 ${m.target_intake} kcal · BMR ${m.bmr} · TDEE ${m.tdee} · 区间内已记录 ${d.totals.logged_days} 天`
    : `${d.range.from} 至 ${d.range.to} · 完善健康档案后显示专属目标与评分`;

  $('kpi-intake').textContent = day.intake_kcal;
  $('kpi-burn').textContent = day.burn_kcal;
  if (m) {
    const diff = day.intake_kcal - m.target_intake;
    $('kpi-balance').textContent = `${diff > 0 ? '+' : ''}${diff}`;
    $('kpi-balance-note').textContent = diff > 100 ? 'kcal · 高于目标' : diff < -100 ? 'kcal · 低于目标' : 'kcal · 贴近目标';
  } else {
    $('kpi-balance').textContent = '—';
    $('kpi-balance-note').textContent = 'kcal';
  }
  $('score-ring').innerHTML = scoreRing(day.score);

  $('insights-list').innerHTML = d.insights
    .map((it) => `<li class="insight ${esc(it.level)}"><span class="insight-dot"></span><p>${esc(it.text)}</p></li>`)
    .join('');
  const note = $('llm-note');
  if (d.llm.used) {
    note.hidden = false;
    note.textContent = '以上含大模型生成的个性化摘要（超时或失败会自动降级为规则洞察）。';
  } else if (d.llm.enabled && d.llm.fallback) {
    note.hidden = false;
    note.textContent = '大模型摘要本次不可用，已自动降级为规则洞察。';
  } else {
    note.hidden = true;
  }

  $('chart-calorie').innerHTML = calorieChart(d.daily);
  const macros = day.macros;
  $('chart-macro').innerHTML = macroDonut(macros, day.intake_kcal);
  $('macro-legend').innerHTML = [
    ['蛋白质', 'protein', macros.protein_g, macros.protein_pct],
    ['碳水化合物', 'carbs', macros.carbs_g, macros.carbs_pct],
    ['脂肪', 'fat', macros.fat_g, macros.fat_pct],
  ]
    .map(([label, key, g, pct]) => `<li><i class="sw sw-${key}"></i>${label} <b>${pct}%</b> <span class="muted">${g} g</span></li>`)
    .join('');

  const lim = day.limits;
  const nut = day.nutrients;
  const rows = [
    { label: '钠', value: nut.sodium_mg, target: lim.sodium_mg, unit: 'mg', kind: 'limit' },
    { label: '添加糖', value: nut.sugar_g, target: lim.sugar_g, unit: 'g', kind: 'limit' },
    { label: '膳食纤维', value: nut.fiber_g, target: lim.fiber_g, unit: 'g', kind: 'goal' },
    { label: '蛋白质', value: nut.protein_g, target: lim.protein_target_g, unit: 'g', kind: 'goal' },
  ];
  $('nutrient-bars').innerHTML = rows
    .filter((r) => r.target !== null && r.target !== undefined)
    .map((r) => {
      const pct = Math.round((r.value / r.target) * 100);
      const width = Math.max(0, Math.min(100, pct));
      const cls = r.kind === 'limit'
        ? (pct > 100 ? 'over' : pct >= 80 ? 'near' : 'ok')
        : (pct >= 90 ? 'ok' : pct >= 50 ? 'near' : 'low');
      const noteText = r.kind === 'limit'
        ? (pct > 100 ? `超出 ${pct - 100}%` : `占上限 ${pct}%`)
        : (pct >= 100 ? '已达标' : `完成 ${pct}%`);
      return `<div class="bar-row">
        <div class="bar-head"><span>${r.label}</span><span>${fmt(r.value)} / ${fmt(r.target)} ${r.unit} · ${noteText}</span></div>
        <div class="bar-track"><div class="bar-fill ${cls}" style="width:${width}%"></div></div>
      </div>`;
    })
    .join('');

  $('heatmap').innerHTML = d.heatmap
    .map((h) => `<i class="hm h${h.level}" title="${esc(h.date)} · ${h.minutes} 分钟"></i>`)
    .join('');

  $('chart-body').innerHTML = bodyChart(d.body, d.profile?.target_weight_kg ?? null);

  const parts = day.score_parts || [];
  $('score-parts').innerHTML = parts.length
    ? parts.map((p) => `<div class="part-row">
        <div class="part-main"><span class="part-label">${esc(p.label)}</span><span class="part-detail muted">${esc(p.detail)}</span></div>
        <div class="part-meter"><div class="part-track"><div class="part-fill" style="width:${Math.round((p.score / p.max) * 100)}%"></div></div><span class="part-score">${p.score}/${p.max}</span></div>
      </div>`).join('')
    : '<p class="muted">完善健康档案后生成评分构成。</p>';
}

// ---------- 健康档案 ----------
function fillProfileForm() {
  const p = state.profile || {};
  $('pf-gender').value = p.gender || 'male';
  $('pf-age').value = p.age ?? '';
  $('pf-height').value = p.height_cm ?? '';
  $('pf-weight').value = p.weight_kg ?? '';
  $('pf-fat').value = p.body_fat_pct ?? '';
  $('pf-waist').value = p.waist_cm ?? '';
  $('pf-activity').value = p.activity_level || 'light';
  $('pf-goal').value = p.goal || 'lose';
  $('pf-target-weight').value = p.target_weight_kg ?? '';
  $('pf-target-fat').value = p.target_body_fat_pct ?? '';
}

function readProfileForm() {
  const num = (id) => {
    const v = $(id).value.trim();
    return v === '' ? null : Number(v);
  };
  return {
    gender: $('pf-gender').value,
    age: num('pf-age'),
    height_cm: num('pf-height'),
    weight_kg: num('pf-weight'),
    body_fat_pct: num('pf-fat'),
    waist_cm: num('pf-waist'),
    activity_level: $('pf-activity').value,
    goal: $('pf-goal').value,
    target_weight_kg: num('pf-target-weight'),
    target_body_fat_pct: num('pf-target-fat'),
  };
}

function renderMetrics() {
  const m = state.metrics;
  const p = state.profile;
  if (!m || !p) {
    $('metrics-box').innerHTML = '<p class="muted">保存档案后显示 BMI、BMR、TDEE 与每日推荐摄入。</p>';
    return;
  }
  const bmiLabel = m.bmi < 18.5 ? '偏瘦' : m.bmi < 24 ? '正常' : m.bmi < 28 ? '超重' : '肥胖';
  const goalLabel = GOAL_LABELS[p.goal] || p.goal;
  $('metrics-box').innerHTML = `
    <div class="metric"><span>BMI</span><strong>${m.bmi}</strong><small>${bmiLabel}</small></div>
    <div class="metric"><span>基础代谢 BMR</span><strong>${m.bmr}</strong><small>kcal / 天</small></div>
    <div class="metric"><span>每日总消耗 TDEE</span><strong>${m.tdee}</strong><small>kcal / 天</small></div>
    <div class="metric highlight"><span>每日推荐摄入（${goalLabel}）</span><strong>${m.target_intake}</strong><small>kcal / 天</small></div>
    <div class="metric"><span>蛋白质目标</span><strong>${m.protein_target_g}</strong><small>g / 天</small></div>
    <p class="muted small">计算口径：Mifflin-St Jeor 公式 × 活动系数；当前目标下每日热量${GOAL_DELTA_TEXT[p.goal]}，且不低于 1200 kcal。体脂率 ${p.body_fat_pct ?? '—'}% · 目标体重 ${p.target_weight_kg ?? '—'} kg</p>`;
}

async function submitProfile(e) {
  e.preventDefault();
  hideError($('profile-error'));
  $('profile-saved').hidden = true;
  const payload = readProfileForm();
  if (!payload.age || !payload.height_cm || !payload.weight_kg) {
    return showError($('profile-error'), '请填写年龄、身高和当前体重');
  }
  try {
    const res = await api('/api/profile', { method: 'PUT', body: payload });
    state.profile = res.profile;
    state.metrics = res.metrics;
    renderMetrics();
    $('profile-saved').hidden = false;
    toast('健康档案已保存，能量画像已更新');
    await loadDashboard();
  } catch (err) {
    showError($('profile-error'), err.message);
  }
}

// ---------- 饮食记录 ----------
function fillFoodSelect(items) {
  const sel = $('food-select');
  const list = items && items.length ? items : [];
  if (!list.length) {
    sel.innerHTML = '<option value="">未找到匹配食物，试试其他关键词</option>';
    return;
  }
  sel.innerHTML = '<option value="">请选择食物</option>' +
    list.map((f) => `<option value="${f.id}">${esc(f.name)}（${f.kcal} kcal / 100g）</option>`).join('');
}

let foodTimer = null;
function onFoodSearch() {
  clearTimeout(foodTimer);
  foodTimer = setTimeout(async () => {
    const q = $('food-search').value.trim();
    try {
      const data = await api(`/api/foods?q=${encodeURIComponent(q)}`);
      fillFoodSelect(data.items);
    } catch (err) {
      toast(err.message, true);
    }
  }, 180);
}

async function loadMeals() {
  if (!state.me) return;
  const date = $('meal-date').value || todayStr();
  try {
    const data = await api(`/api/meals?date=${encodeURIComponent(date)}`);
    const tbody = $('meal-tbody');
    if (!data.items.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-cell">当日暂无饮食记录</td></tr>';
    } else {
      tbody.innerHTML = data.items
        .map((it) => `<tr>
          <td>${MEAL_LABELS[it.meal] || it.meal}</td>
          <td>${esc(it.foodName)}</td>
          <td class="num">${it.grams}</td>
          <td class="num">${it.nutrients.kcal}</td>
          <td class="num">${it.nutrients.protein_g}</td>
          <td class="num">${it.nutrients.fat_g}</td>
          <td class="num">${it.nutrients.carbs_g}</td>
          <td class="num">${it.nutrients.sodium_mg}</td>
          <td class="num"><button type="button" class="btn ghost small danger" data-del-meal="${it.id}">删除</button></td>
        </tr>`)
        .join('');
    }
    $('meal-totals').textContent = data.items.length
      ? `合计 ${data.totals.kcal} kcal · 蛋白质 ${data.totals.protein_g} g · 脂肪 ${data.totals.fat_g} g · 碳水 ${data.totals.carbs_g} g · 钠 ${data.totals.sodium_mg} mg`
      : '';
  } catch (err) {
    toast(err.message, true);
  }
}

async function submitMeal(e) {
  e.preventDefault();
  hideError($('meal-error'));
  const foodId = Number($('food-select').value);
  const grams = Number($('meal-grams').value);
  if (!foodId) return showError($('meal-error'), '请先搜索并选择食物');
  if (!Number.isFinite(grams) || grams < 1 || grams > 2000) return showError($('meal-error'), '克数需在 1–2000 之间');
  try {
    await api('/api/meals', {
      method: 'POST',
      body: { date: $('meal-date').value || todayStr(), meal: $('meal-type').value, foodId, grams },
    });
    toast('已添加饮食记录');
    await Promise.all([loadMeals(), loadDashboard()]);
  } catch (err) {
    showError($('meal-error'), err.message);
  }
}

// ---------- 运动记录 ----------
function fillExerciseSelect() {
  const cat = $('ex-category').value;
  const list = state.exercises.filter((x) => !cat || x.category === cat);
  $('ex-select').innerHTML = list
    .map((x) => `<option value="${x.id}">${esc(x.name)}（${CATEGORY_LABELS[x.category] || x.category} · MET ${x.met}）</option>`)
    .join('');
}

async function loadExercise() {
  if (!state.me) return;
  const date = $('exercise-date').value || todayStr();
  try {
    const data = await api(`/api/exercise-logs?date=${encodeURIComponent(date)}`);
    const tbody = $('exercise-tbody');
    if (!data.items.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">当日暂无运动记录</td></tr>';
    } else {
      tbody.innerHTML = data.items
        .map((it) => `<tr>
          <td>${esc(it.exerciseName)}</td>
          <td>${CATEGORY_LABELS[it.category] || it.category}</td>
          <td class="num">${it.minutes}</td>
          <td>${PERIOD_LABELS[it.period] || it.period}</td>
          <td class="num">${it.kcal}</td>
          <td class="num"><button type="button" class="btn ghost small danger" data-del-exercise="${it.id}">删除</button></td>
        </tr>`)
        .join('');
    }
    $('exercise-totals').textContent = data.items.length ? `合计 ${data.total_minutes} 分钟 · 消耗 ${data.total_kcal} kcal` : '';
  } catch (err) {
    toast(err.message, true);
  }
}

async function submitExercise(e) {
  e.preventDefault();
  hideError($('exercise-error'));
  const exerciseId = Number($('ex-select').value);
  const minutes = Number($('ex-minutes').value);
  if (!exerciseId) return showError($('exercise-error'), '请选择运动项目');
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) return showError($('exercise-error'), '时长需在 1–600 分钟之间');
  try {
    await api('/api/exercise-logs', {
      method: 'POST',
      body: { date: $('exercise-date').value || todayStr(), exerciseId, minutes, period: $('ex-period').value },
    });
    toast('已添加运动记录');
    await Promise.all([loadExercise(), loadDashboard()]);
  } catch (err) {
    showError($('exercise-error'), err.message);
  }
}

// ---------- 事件绑定 ----------
function bindEvents() {
  $('tab-login').addEventListener('click', () => setAuthMode('login'));
  $('tab-register').addEventListener('click', () => setAuthMode('register'));
  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    hideError($('auth-error'));
    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;
    if (!email || !password) return showError($('auth-error'), '请输入邮箱和密码');
    $('auth-submit').disabled = true;
    try {
      const data = await api(`/api/auth/${state.mode === 'login' ? 'login' : 'register'}`, { method: 'POST', body: { email, password } });
      state.me = data.user;
      $('auth-password').value = '';
      await enterApp();
      toast(state.mode === 'login' ? '登录成功' : '注册成功，欢迎使用健迹');
    } catch (err) {
      showError($('auth-error'), err.message);
    } finally {
      $('auth-submit').disabled = false;
    }
  });

  document.querySelectorAll('#main-tabs .tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  $('logout-btn').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* 忽略网络错误，仍回到登录页 */ }
    state.me = null;
    state.profile = null;
    state.metrics = null;
    showAuth();
    setAuthMode('login');
  });

  $('range-select').addEventListener('change', () => loadDashboard());
  $('profile-form').addEventListener('submit', submitProfile);

  $('meal-date').addEventListener('change', () => loadMeals());
  $('food-search').addEventListener('input', onFoodSearch);
  $('meal-form').addEventListener('submit', submitMeal);
  $('meal-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-meal]');
    if (!btn) return;
    try {
      await api(`/api/meals/${btn.dataset.delMeal}`, { method: 'DELETE' });
      toast('已删除饮食记录');
      await Promise.all([loadMeals(), loadDashboard()]);
    } catch (err) {
      toast(err.message, true);
    }
  });

  $('exercise-date').addEventListener('change', () => loadExercise());
  $('ex-category').addEventListener('change', fillExerciseSelect);
  $('exercise-form').addEventListener('submit', submitExercise);
  $('exercise-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-exercise]');
    if (!btn) return;
    try {
      await api(`/api/exercise-logs/${btn.dataset.delExercise}`, { method: 'DELETE' });
      toast('已删除运动记录');
      await Promise.all([loadExercise(), loadDashboard()]);
    } catch (err) {
      toast(err.message, true);
    }
  });
}

async function boot() {
  $('meal-date').value = todayStr();
  $('exercise-date').value = todayStr();
  bindEvents();
  setAuthMode('login');
  try {
    const me = await api('/api/me');
    state.me = me.user;
    await enterApp();
  } catch {
    showAuth();
  }
}

boot();
