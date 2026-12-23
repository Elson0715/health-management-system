// 健康计算核心：全部为纯函数，便于单元测试与在接口层复用。
export const ACTIVITY_FACTORS = Object.freeze({
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
});

export const ACTIVITY_LABELS = Object.freeze({
  sedentary: '久坐（几乎不运动）',
  light: '轻度活动（每周 1–3 次）',
  moderate: '中度活动（每周 3–5 次）',
  active: '高强度活动（每周 6–7 次）',
});

export const GOAL_DELTA = Object.freeze({ lose: -400, keep: 0, gain: 250 });
export const GOAL_LABELS = Object.freeze({ lose: '减脂', keep: '维持体重', gain: '增肌' });

export const MIN_INTAKE_KCAL = 1000;
export const SODIUM_LIMIT_MG = 2000;
export const SUGAR_LIMIT_G = 50;
export const SUGAR_IDEAL_G = 25;
export const FIBER_TARGET_G = 25;

export function round1(n) {
  // 先乘 10 再加极小量再取整：避免 25.9 * 1.5 = 38.849999999999994 这类浮点误差把 .85 舍成 .8
  return Math.round(n * 10 + 1e-9) / 10;
}

export function calcBmi(heightCm, weightKg) {
  const m = heightCm / 100;
  return round1(weightKg / (m * m));
}

// Mifflin-St Jeor 公式
export function calcBmr({ gender, age, height_cm, weight_kg }) {
  const base = 10 * weight_kg + 6.25 * height_cm - 5 * age;
  return gender === 'male' ? base + 5 : base - 161;
}

export function calcTdee(profile) {
  return round1(calcBmr(profile) * ACTIVITY_FACTORS[profile.activity_level]);
}

export function calcTargetIntake(profile) {
  const raw = calcBmr(profile) * ACTIVITY_FACTORS[profile.activity_level] + GOAL_DELTA[profile.goal];
  return Math.round(Math.max(MIN_INTAKE_KCAL, raw));
}

export function proteinTargetG(weightKg, goal) {
  return round1(weightKg * (goal === 'keep' ? 1.0 : 1.2));
}

export function calcMetrics(profile) {
  return {
    bmi: calcBmi(profile.height_cm, profile.weight_kg),
    bmr: round1(calcBmr(profile)),
    tdee: calcTdee(profile),
    target_intake: calcTargetIntake(profile),
    protein_target_g: proteinTargetG(profile.weight_kg, profile.goal),
  };
}

// 运动消耗（kcal）= MET × 体重(kg) × 时长(h)
export function calcExerciseKcal(met, weightKg, minutes) {
  return Math.round(met * weightKg * (minutes / 60));
}

// 食物营养：每 100 g 数值按克数等比换算
export function calcFoodNutrients(food, grams) {
  const f = grams / 100;
  return {
    kcal: Math.round(food.kcal * f),
    protein_g: round1(food.protein_g * f),
    carbs_g: round1(food.carbs_g * f),
    fat_g: round1(food.fat_g * f),
    fiber_g: round1(food.fiber_g * f),
    sodium_mg: round1(food.sodium_mg * f),
    sugar_g: round1(food.sugar_g * f),
  };
}

// ---------- 日期工具（统一 YYYY-MM-DD，按 UTC 正午计算避免夏令时误差） ----------
export function isValidDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function todayLocalStr(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  dt.setUTCDate(dt.getUTCDate() + n);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

// 返回以 end 结尾、长度为 days 的升序日期数组
export function dateRange(end, days) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) out.push(addDays(end, -i));
  return out;
}
