import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcBmi, calcBmr, calcTdee, calcTargetIntake, calcMetrics,
  calcExerciseKcal, calcFoodNutrients, dateRange, isValidDateStr,
} from '../src/calc.js';

test('T2 健康计算：男性 BMR / TDEE / 推荐摄入（Mifflin-St Jeor）', () => {
  const p = { gender: 'male', age: 25, height_cm: 178, weight_kg: 80, activity_level: 'moderate', goal: 'lose' };
  assert.equal(calcBmr(p), 1792.5);
  assert.equal(calcTdee(p), 2778.4);
  assert.equal(calcTargetIntake(p), 2378);
  const m = calcMetrics(p);
  assert.equal(m.bmi, 25.2);
  assert.equal(m.bmr, 1792.5);
  assert.equal(m.protein_target_g, 96);
});

test('T2 健康计算：女性 BMR 与 1200 kcal 下限保护', () => {
  const p = { gender: 'female', age: 30, height_cm: 165, weight_kg: 60, activity_level: 'sedentary', goal: 'keep' };
  assert.equal(calcBmr(p), 1320.25);
  assert.equal(calcTargetIntake(p), 1584);
  const tiny = { gender: 'female', age: 30, height_cm: 150, weight_kg: 45, activity_level: 'sedentary', goal: 'lose' };
  assert.equal(calcTargetIntake(tiny), 1200);
});

test('T2 运动消耗 = MET × 体重 × 时长(h)', () => {
  assert.equal(calcExerciseKcal(8.0, 70, 30), 280);
  assert.equal(calcExerciseKcal(8.0, 70, 90), 840);
  assert.equal(calcExerciseKcal(3.0, 60, 60), 180);
});

test('T5 食物营养按克数等比换算', () => {
  const rice = { kcal: 116, protein_g: 2.6, carbs_g: 25.9, fat_g: 0.3, fiber_g: 0.3, sodium_mg: 2, sugar_g: 0 };
  const one = calcFoodNutrients(rice, 100);
  const two = calcFoodNutrients(rice, 200);
  assert.equal(one.kcal, 116);
  assert.equal(two.kcal, 232);
  assert.equal(two.protein_g, 5.2);
  assert.equal(calcFoodNutrients(rice, 150).carbs_g, 38.9);
});

test('日期工具：合法性校验与连续日期序列', () => {
  assert.equal(isValidDateStr('2026-12-20'), true);
  assert.equal(isValidDateStr('2026-02-30'), false);
  assert.equal(isValidDateStr('2026/12/20'), false);
  assert.deepEqual(dateRange('2026-12-20', 3), ['2026-12-18', '2026-12-19', '2026-12-20']);
  assert.deepEqual(dateRange('2026-03-01', 2), ['2026-02-28', '2026-03-01']);
});
