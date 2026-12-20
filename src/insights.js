import { round1, SODIUM_LIMIT_MG, SUGAR_LIMIT_G, SUGAR_IDEAL_G, FIBER_TARGET_G } from './calc.js';

// 三大营养素供能占比（蛋白/碳水 4 kcal/g，脂肪 9 kcal/g）
export function macroPercents({ protein_g = 0, carbs_g = 0, fat_g = 0 }) {
  const pK = protein_g * 4;
  const cK = carbs_g * 4;
  const fK = fat_g * 9;
  const total = pK + cK + fK;
  if (total <= 0) return { protein_pct: 0, carbs_pct: 0, fat_pct: 0 };
  return {
    protein_pct: round1((pK / total) * 100),
    carbs_pct: round1((cK / total) * 100),
    fat_pct: round1((fK / total) * 100),
  };
}

// 综合健康评分（0–100）：热量 30 + 蛋白质 15 + 脂肪供能比 10 + 钠 15 + 糖 10 + 纤维 10 + 运动 10
export function scoreDay({
  intake_kcal, target_kcal, protein_g, protein_target_g,
  fat_pct, sodium_mg, sugar_g, fiber_g, exercise_min,
}) {
  const parts = [];
  const add = (key, label, score, max, detail) => parts.push({ key, label, score, max, detail });

  if (!intake_kcal || intake_kcal <= 0) {
    add('calorie', '热量控制', 0, 30, '今日未记录饮食');
  } else {
    const diffRatio = Math.abs(intake_kcal - target_kcal) / target_kcal;
    let score = 5;
    if (diffRatio <= 0.05) score = 30;
    else if (diffRatio <= 0.1) score = 24;
    else if (diffRatio <= 0.2) score = 15;
    add('calorie', '热量控制', score, 30, `摄入 ${Math.round(intake_kcal)} / 目标 ${Math.round(target_kcal)} kcal`);
  }

  let pScore = 0;
  const pRatio = protein_target_g > 0 ? protein_g / protein_target_g : 0;
  if (pRatio >= 0.9) pScore = 15;
  else if (pRatio >= 0.7) pScore = 10;
  else if (pRatio >= 0.5) pScore = 5;
  add('protein', '蛋白质', pScore, 15, `摄入 ${round1(protein_g)} g / 目标 ${protein_target_g} g`);

  let fScore = 0;
  if (intake_kcal > 0) {
    if (fat_pct >= 20 && fat_pct <= 30) fScore = 10;
    else if (fat_pct >= 15 && fat_pct < 35) fScore = 6;
    else fScore = 2;
  }
  add('fat', '脂肪供能比', fScore, 10, `供能比 ${fat_pct}%（建议 20%–30%）`);

  let naScore = 0;
  if (intake_kcal > 0) {
    if (sodium_mg <= SODIUM_LIMIT_MG) naScore = 15;
    else if (sodium_mg <= 2500) naScore = 9;
    else if (sodium_mg <= 3000) naScore = 4;
  }
  add('sodium', '钠', naScore, 15, `摄入 ${round1(sodium_mg)} mg / 上限 ${SODIUM_LIMIT_MG} mg`);

  let sugarScore = 0;
  if (intake_kcal > 0) {
    if (sugar_g <= SUGAR_IDEAL_G) sugarScore = 10;
    else if (sugar_g <= SUGAR_LIMIT_G) sugarScore = 6;
    else if (sugar_g <= 75) sugarScore = 2;
  }
  add('sugar', '添加糖', sugarScore, 10, `摄入 ${round1(sugar_g)} g / 上限 ${SUGAR_LIMIT_G} g`);

  let fiberScore = 0;
  if (intake_kcal > 0) {
    if (fiber_g >= FIBER_TARGET_G) fiberScore = 10;
    else if (fiber_g >= 15) fiberScore = 6;
    else if (fiber_g > 0) fiberScore = 3;
  }
  add('fiber', '膳食纤维', fiberScore, 10, `摄入 ${round1(fiber_g)} g / 目标 ${FIBER_TARGET_G} g`);

  let exScore = 0;
  if (exercise_min >= 30) exScore = 10;
  else if (exercise_min >= 15) exScore = 6;
  else if (exercise_min > 0) exScore = 3;
  add('exercise', '运动达标', exScore, 10, `今日运动 ${Math.round(exercise_min)} 分钟（目标 ≥30）`);

  const score = parts.reduce((sum, p) => sum + p.score, 0);
  return { score, parts };
}

// 规则洞察：返回 1–6 条中文建议；level: good / warn / info
export function buildInsights({
  intake_kcal, target_kcal, protein_g, protein_target_g,
  sodium_mg, sugar_g, fiber_g, exercise_min,
}) {
  const out = [];
  const add = (level, text) => out.push({ level, text });

  if (!intake_kcal || intake_kcal <= 0) {
    add('info', '今日尚未记录饮食，记录三餐后即可生成热量平衡与营养分析。');
  } else {
    const diffPct = Math.round(((intake_kcal - target_kcal) / target_kcal) * 100);
    if (intake_kcal > target_kcal * 1.1) {
      add('warn', `今日摄入 ${Math.round(intake_kcal)} kcal，超出目标 ${Math.round(target_kcal)} kcal 约 ${diffPct}%，建议下一餐减量或增加 30 分钟有氧运动。`);
    } else if (intake_kcal < target_kcal * 0.8) {
      add('warn', `今日摄入 ${Math.round(intake_kcal)} kcal，低于目标 ${Math.round(target_kcal)} kcal 约 ${Math.abs(diffPct)}%，长期过低摄入会降低基础代谢，请保证主食与蛋白质。`);
    } else {
      add('good', `今日摄入 ${Math.round(intake_kcal)} kcal，与目标 ${Math.round(target_kcal)} kcal 相差 ${Math.abs(diffPct)}%，热量控制良好。`);
    }

    if (sodium_mg > SODIUM_LIMIT_MG) {
      const pct = Math.round(((sodium_mg - SODIUM_LIMIT_MG) / SODIUM_LIMIT_MG) * 100);
      add('warn', `今日钠摄入 ${round1(sodium_mg)} mg，超过推荐上限 ${SODIUM_LIMIT_MG} mg 约 ${pct}%，下一餐建议少酱料、少加工食品。`);
    } else {
      add('good', `钠摄入 ${round1(sodium_mg)} mg，未超过 ${SODIUM_LIMIT_MG} mg 上限。`);
    }

    if (sugar_g > SUGAR_LIMIT_G) {
      add('warn', `今日添加糖 ${round1(sugar_g)} g，超过 ${SUGAR_LIMIT_G} g 上限，建议用水果替代含糖饮料与甜点。`);
    } else if (sugar_g > SUGAR_IDEAL_G) {
      add('info', `添加糖 ${round1(sugar_g)} g，未超 ${SUGAR_LIMIT_G} g 上限但高于 ${SUGAR_IDEAL_G} g 理想值，注意饮品与零食中的隐形糖。`);
    }

    if (fiber_g < FIBER_TARGET_G) {
      add(fiber_g < 15 ? 'warn' : 'info', `膳食纤维仅 ${round1(fiber_g)} g，距 ${FIBER_TARGET_G} g 目标还差 ${round1(FIBER_TARGET_G - fiber_g)} g，可增加蔬菜、全谷物与豆类。`);
    }

    const pRatio = protein_target_g > 0 ? protein_g / protein_target_g : 0;
    if (pRatio < 0.7) {
      add('warn', `蛋白质摄入 ${round1(protein_g)} g，仅达目标 ${protein_target_g} g 的 ${Math.round(pRatio * 100)}%，可补充鸡蛋、牛奶、豆制品或瘦肉。`);
    } else if (pRatio >= 0.9) {
      add('good', `蛋白质 ${round1(protein_g)} g，已达到目标 ${protein_target_g} g 的 ${Math.round(pRatio * 100)}%。`);
    }
  }

  if (exercise_min <= 0) {
    add('info', '今日尚无运动记录，建议完成至少 30 分钟中等强度运动（如快走、慢跑、骑行）。');
  } else if (exercise_min >= 30) {
    add('good', `今日运动 ${Math.round(exercise_min)} 分钟，已达成每日 30 分钟活动目标。`);
  } else {
    add('info', `今日运动 ${Math.round(exercise_min)} 分钟，距离 30 分钟目标还差 ${Math.round(30 - exercise_min)} 分钟。`);
  }

  return out.slice(0, 6);
}

export function analyzeDay(ctx) {
  const { score, parts } = scoreDay(ctx);
  const insights = buildInsights(ctx);
  return { score, parts, insights };
}
