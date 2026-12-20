import { randomBytes, scryptSync } from 'node:crypto';
import { loadConfig } from '../src/config.js';
import { openDb, nowIso } from '../src/db.js';
import * as calc from '../src/calc.js';

// 种子脚本：可重复执行（幂等）。演示账号 + 近 14 天饮食 / 运动 / 身体指标。
const config = loadConfig(process.env, process.cwd());
const db = openDb(config.dbPath);

const DEMO_EMAIL = 'demo@jianji.app';
const DEMO_PASSWORD = 'Demo@12345';
const PROFILE = {
  gender: 'male', age: 25, height_cm: 178, weight_kg: 80, body_fat_pct: 18.5, waist_cm: 82,
  activity_level: 'moderate', goal: 'lose', target_weight_kg: 74, target_body_fat_pct: 15,
};

let user = db.prepare('SELECT * FROM users WHERE email = ?').get(DEMO_EMAIL);
const salt = randomBytes(16).toString('hex');
const hash = scryptSync(DEMO_PASSWORD, salt, 64).toString('hex');
if (!user) {
  const info = db.prepare('INSERT INTO users (email, password_hash, salt, created_at) VALUES (?,?,?,?)').run(DEMO_EMAIL, hash, salt, nowIso());
  user = { id: Number(info.lastInsertRowid) };
} else {
  db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, user.id);
}
const userId = Number(user.id);

db.prepare('DELETE FROM meal_logs WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM exercise_logs WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM body_metrics WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM profiles WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);

const updatedAt = nowIso();
db.prepare(
  `INSERT INTO profiles (user_id, gender, age, height_cm, weight_kg, body_fat_pct, waist_cm, activity_level, goal, target_weight_kg, target_body_fat_pct, updated_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
).run(
  userId, PROFILE.gender, PROFILE.age, PROFILE.height_cm, PROFILE.weight_kg, PROFILE.body_fat_pct, PROFILE.waist_cm,
  PROFILE.activity_level, PROFILE.goal, PROFILE.target_weight_kg, PROFILE.target_body_fat_pct, updatedAt,
);

const foods = new Map(db.prepare('SELECT * FROM foods').all().map((f) => [f.name, f]));
const exercises = new Map(db.prepare('SELECT * FROM exercises').all().map((e) => [e.name, e]));
const mealStmt = db.prepare('INSERT INTO meal_logs (user_id, log_date, meal, food_id, grams, created_at) VALUES (?,?,?,?,?,?)');
const exStmt = db.prepare('INSERT INTO exercise_logs (user_id, log_date, exercise_id, minutes, period, kcal, created_at) VALUES (?,?,?,?,?,?,?)');
const bodyStmt = db.prepare('INSERT INTO body_metrics (user_id, log_date, weight_kg, body_fat_pct, created_at) VALUES (?,?,?,?,?)');

const FOOD_TEMPLATES = {
  A: [
    ['breakfast', '燕麦片', 60], ['breakfast', '牛奶', 250], ['breakfast', '鸡蛋', 50],
    ['lunch', '米饭', 200], ['lunch', '鸡胸肉', 150], ['lunch', '西兰花', 200],
    ['dinner', '红薯', 200], ['dinner', '三文鱼', 100], ['dinner', '菠菜', 150], ['snack', '苹果', 200],
  ],
  B: [
    ['breakfast', '馒头', 100], ['breakfast', '牛奶', 250],
    ['lunch', '米饭', 250], ['lunch', '猪里脊', 120], ['lunch', '番茄', 150],
    ['dinner', '米饭', 150], ['dinner', '北豆腐', 150], ['dinner', '白菜', 200], ['dinner', '橄榄油', 10],
    ['snack', '香蕉', 120],
  ],
  C: [
    ['breakfast', '全麦面包', 80], ['breakfast', '奶茶（全糖）', 500],
    ['lunch', '方便面', 100], ['lunch', '炸鸡', 150],
    ['dinner', '米饭', 200], ['dinner', '炸鸡', 100], ['dinner', '可乐', 330],
    ['snack', '薯片', 60], ['snack', '蛋糕', 80],
  ],
};
const EXERCISE_TEMPLATES = [
  [['快走（5.5 km/h）', 40, 'morning'], ['拉伸', 15, 'evening']],
  [['慢跑（8 km/h）', 30, 'evening']],
  [['慢跑（8 km/h）', 35, 'evening'], ['俯卧撑', 15, 'afternoon']],
  [['羽毛球', 60, 'afternoon']],
  [['骑行（休闲）', 45, 'evening']],
];

const today = calc.todayLocalStr();
db.exec('BEGIN');
try {
  for (let i = 13; i >= 0; i--) {
    const date = calc.addDays(today, -i);
    bodyStmt.run(userId, date, calc.round1(80 + i * 0.09), calc.round1(18.5 + i * 0.07), nowIso());
    const foodKey = ['C', 'B', 'A', 'B', 'A'][i % 5];
    for (const [meal, name, grams] of FOOD_TEMPLATES[foodKey]) {
      const f = foods.get(name);
      if (!f) throw new Error(`种子数据缺少食物：${name}`);
      mealStmt.run(userId, date, meal, f.id, grams, nowIso());
    }
    for (const [name, minutes, period] of EXERCISE_TEMPLATES[i % 5]) {
      const e = exercises.get(name);
      if (!e) throw new Error(`种子数据缺少运动：${name}`);
      const kcal = calc.calcExerciseKcal(e.met, PROFILE.weight_kg, minutes);
      exStmt.run(userId, date, e.id, minutes, period, kcal, nowIso());
    }
  }
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}

const counts = {
  meals: Number(db.prepare('SELECT COUNT(*) AS c FROM meal_logs WHERE user_id = ?').get(userId).c),
  exercises: Number(db.prepare('SELECT COUNT(*) AS c FROM exercise_logs WHERE user_id = ?').get(userId).c),
  body: Number(db.prepare('SELECT COUNT(*) AS c FROM body_metrics WHERE user_id = ?').get(userId).c),
};
console.log(`[seed] 演示账号：${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
console.log(`[seed] 已写入 ${counts.meals} 条饮食、${counts.exercises} 条运动、${counts.body} 条身体指标（近 14 天）`);
console.log(`[seed] 数据库文件：${config.dbPath}`);
db.close();
