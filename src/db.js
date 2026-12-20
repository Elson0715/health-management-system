import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { FOODS, EXERCISES } from './reference-data.js';

export function nowIso() {
  return new Date().toISOString();
}

export function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  seedReference(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profiles (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      gender TEXT NOT NULL CHECK (gender IN ('female','male')),
      age INTEGER NOT NULL,
      height_cm REAL NOT NULL,
      weight_kg REAL NOT NULL,
      body_fat_pct REAL,
      waist_cm REAL,
      activity_level TEXT NOT NULL CHECK (activity_level IN ('sedentary','light','moderate','active')),
      goal TEXT NOT NULL CHECK (goal IN ('lose','keep','gain')),
      target_weight_kg REAL,
      target_body_fat_pct REAL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS foods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      kcal REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbs_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      fiber_g REAL NOT NULL,
      sodium_mg REAL NOT NULL,
      sugar_g REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('cardio','strength','sport')),
      met REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meal_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      log_date TEXT NOT NULL,
      meal TEXT NOT NULL CHECK (meal IN ('breakfast','lunch','dinner','snack')),
      food_id INTEGER NOT NULL REFERENCES foods(id),
      grams REAL NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exercise_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      log_date TEXT NOT NULL,
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      minutes REAL NOT NULL,
      period TEXT NOT NULL CHECK (period IN ('morning','afternoon','evening','any')),
      kcal REAL NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS body_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      log_date TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      body_fat_pct REAL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, log_date)
    );
    CREATE INDEX IF NOT EXISTS idx_meal_logs_user_date ON meal_logs(user_id, log_date);
    CREATE INDEX IF NOT EXISTS idx_exercise_logs_user_date ON exercise_logs(user_id, log_date);
    CREATE INDEX IF NOT EXISTS idx_body_metrics_user_date ON body_metrics(user_id, log_date);
  `);
}

function seedReference(db) {
  const foodCount = db.prepare('SELECT COUNT(*) AS c FROM foods').get().c;
  if (Number(foodCount) === 0) {
    const stmt = db.prepare(
      'INSERT INTO foods (name, category, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg, sugar_g) VALUES (?,?,?,?,?,?,?,?,?)',
    );
    db.exec('BEGIN');
    try {
      for (const f of FOODS) {
        stmt.run(f.name, f.category, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fiber_g, f.sodium_mg, f.sugar_g);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  const exCount = db.prepare('SELECT COUNT(*) AS c FROM exercises').get().c;
  if (Number(exCount) === 0) {
    const stmt = db.prepare('INSERT INTO exercises (name, category, met) VALUES (?,?,?)');
    db.exec('BEGIN');
    try {
      for (const e of EXERCISES) stmt.run(e.name, e.category, e.met);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export function getProfile(db, userId) {
  const row = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId);
  if (!row) return null;
  return {
    user_id: Number(row.user_id),
    gender: row.gender,
    age: Number(row.age),
    height_cm: Number(row.height_cm),
    weight_kg: Number(row.weight_kg),
    body_fat_pct: row.body_fat_pct === null ? null : Number(row.body_fat_pct),
    waist_cm: row.waist_cm === null ? null : Number(row.waist_cm),
    activity_level: row.activity_level,
    goal: row.goal,
    target_weight_kg: row.target_weight_kg === null ? null : Number(row.target_weight_kg),
    target_body_fat_pct: row.target_body_fat_pct === null ? null : Number(row.target_body_fat_pct),
    updated_at: row.updated_at,
  };
}
