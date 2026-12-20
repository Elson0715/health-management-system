# spec.md — 健迹 · 个人全维度健康智能监管与数据洞察系统

> 版本：v1.0（MVP 范围）　方向：数据洞察与可视化　作者：罗致轩（25大数据班 / 25551120027）
>
> 本文件先于代码编写，是后续所有迭代与验收的唯一依据。文末「任务清单」中的 T1–T8 与报告 4.1 表一一对应。

## 1. 背景与一句话定位

为有体重 / 体脂管理需求的在校大学生与年轻上班族，提供一套「记录 → 量化 → 可视化 → 洞察」的个人健康监管 Web 应用：
把零散的饮食、运动与身体指标，换算成贴合个人身体参数的热量平衡账本，并用看板与文字洞察回答「我今天吃得对不对、练得够不够、趋势有没有变好」。

## 2. 范围（先做小、做完整）

原始需求描述共 9 个步骤（多用户账号 → 健康档案 → 运动 → 膳食 → 体脂目标 → 健身计划 → 动作动画库 → 看板 → 模块联动）。按照课程「重点不是功能多，而是真正做完整、真正上线」的要求，v1.0 只交付一个可上线、可测试、可演进的垂直闭环：

### 2.1 本期交付（MVP）

| 编号 | 模块 | 内容 | 类型 |
|---|---|---|---|
| F1 | 多用户账号与健康档案 | 邮箱 + 密码注册 / 登录 / 登出，会话 Cookie，数据按用户隔离；录入性别、年龄、身高、体重、体脂率、腰围、活动水平、目标（减脂 / 维持 / 增肌）、目标体重与目标体脂率；自动计算 BMI、BMR（Mifflin-St Jeor）、TDEE 与每日推荐摄入热量 | 核心功能 |
| F2 | 饮食与运动日志 | 内置食物库（40 项，每 100 g 热量与蛋白 / 碳水 / 脂肪 / 纤维 / 钠 / 糖）与运动库（26 项，MET 系数）；按餐次 / 时段录入，自动换算摄入与消耗；支持按日查询、补录、删除 | 核心功能 |
| F3 | 健康数据可视化看板 | 热量平衡柱线图、三大营养素供能占比环图、钠 / 糖 / 纤维达标进度、近 28 天运动热力日历、体重 / 体脂趋势线、综合健康评分环；支持 7 / 30 / 90 天切换与异常日标注 | 核心功能 |
| F4 | 个性化健康洞察引擎 | 规则引擎输出当日评分拆解与可执行建议（如「钠摄入超上限 40%，下一餐少酱料」）；配置 LLM 后生成自然语言日报，**超时或失败自动降级为规则文案** | 亮点功能 |

### 2.2 明确不做 / 延后（写入报告的「不足与改进」）

- 手机号注册、短信验证码、密码找回、账号注销（依赖短信 / 邮件服务，超出课程边界）。
- 膳食拍照识别（依赖独立视觉推理服务与模型权重，部署成本与失败面过大）；本期用手动检索食物库替代。
- 体脂目标的周速率规划与动态调整、长短周期健身计划生成、动作动画演示库（内容生产量大，非「数据洞察」核心，延后）。
- 健康提醒、周 / 月报导出、健康知识库（延后）。

## 3. 用户、角色与权限

- 单角色：注册用户。无管理员后台。
- 权限规则：除 `/api/auth/*` 与 `/health`、静态资源外，所有 `/api/*` 必须携带有效会话 Cookie，否则 `401`。
- 数据隔离：所有业务表带 `user_id`，读写 SQL 一律带 `user_id = 当前登录用户`；删除接口使用 `WHERE id = ? AND user_id = ?`，命中 0 行返回 `404`（不泄露他人数据是否存在）。
- 会话：登录成功生成 32 字节随机 token，库中只存 SHA-256 摘要；Cookie 为 `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`，生产 HTTPS 下追加 `Secure`。

## 4. 技术方案

| 层 | 选型 | 理由 |
|---|---|---|
| 前端 | 原生 HTML + CSS + ES Module + 手写 SVG 图表 | 零构建、零外部 CDN，离线可演示，部署体积小 |
| 后端 | Node.js ≥ 22.5 内置 `node:http` + `node:sqlite`，零第三方依赖 | 本机 npm 源不可达（实测 8 s 超时），零依赖保证任何环境 `npm test` 可跑 |
| 存储 | SQLite 单文件（`DB_PATH`，默认 `data/jianji.db`） | 持久化简单、无需运维 |
| 测试 | `node:test` + 内置 `fetch` 对临时端口做接口测试 | 不引入 Jest / Supertest 等依赖 |
| 部署 | Docker 单容器（`PORT` 注入），平台侧挂载持久化磁盘 | 单端口 + 数据文件即可上线 |
| CI/CD | GitHub Actions：`lint → test → build → deploy(webhook)` | 与 GitHub 原生集成，失败即阻断部署 |

环境变量（全部仅服务端读取，`.env` 不入库，仓库只提供 `.env.example`）：

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 监听端口 | `3000` |
| `HOST` | 监听地址 | `0.0.0.0` |
| `DB_PATH` | SQLite 文件路径 | `./data/jianji.db` |
| `NODE_ENV` | 运行环境 | `development` |
| `COOKIE_SECURE` | 置 `1` 时会话 Cookie 加 `Secure` | 空 |
| `LLM_API_URL` / `LLM_API_KEY` / `LLM_MODEL` | 可选，OpenAI 兼容的 Chat Completions 接口 | 空（不启用） |
| `LLM_TIMEOUT_MS` | 大模型摘要超时（毫秒） | `4000` |

## 5. 数据模型（SQLite）

```
users(id INTEGER PK, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at TEXT NOT NULL)
sessions(token_hash TEXT PK, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL)
profiles(user_id INTEGER PK REFERENCES users(id) ON DELETE CASCADE, gender TEXT CHECK(gender IN ('female','male')), age INTEGER,
         height_cm REAL, weight_kg REAL, body_fat_pct REAL, waist_cm REAL, activity_level TEXT, goal TEXT CHECK(goal IN ('lose','keep','gain')),
         target_weight_kg REAL, target_body_fat_pct REAL, updated_at TEXT NOT NULL)
foods(id INTEGER PK, name TEXT NOT NULL, category TEXT NOT NULL, kcal REAL, protein_g REAL, carbs_g REAL, fat_g REAL, fiber_g REAL, sodium_mg REAL, sugar_g REAL)
exercises(id INTEGER PK, name TEXT NOT NULL, category TEXT CHECK(category IN ('cardio','strength','sport')), met REAL NOT NULL)
meal_logs(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, log_date TEXT NOT NULL, meal TEXT CHECK(meal IN ('breakfast','lunch','dinner','snack')),
          food_id INTEGER NOT NULL REFERENCES foods(id), grams REAL NOT NULL, created_at TEXT NOT NULL)
exercise_logs(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, log_date TEXT NOT NULL, exercise_id INTEGER NOT NULL REFERENCES exercises(id),
          minutes REAL NOT NULL, period TEXT CHECK(period IN ('morning','afternoon','evening','any')), kcal REAL NOT NULL, created_at TEXT NOT NULL)
body_metrics(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, log_date TEXT NOT NULL, weight_kg REAL NOT NULL, body_fat_pct REAL, created_at TEXT NOT NULL, UNIQUE(user_id, log_date))
```

索引：`meal_logs(user_id, log_date)`、`exercise_logs(user_id, log_date)`、`body_metrics(user_id, log_date)`。日期统一用本地日历日字符串 `YYYY-MM-DD`。

## 6. 计算口径（可验证的常量与公式）

- **BMI** = 体重(kg) / 身高(m)²，保留 1 位小数。
- **BMR（Mifflin-St Jeor）**：男 `10×w + 6.25×h − 5×age + 5`；女 `10×w + 6.25×h − 5×age − 161`。
- **TDEE** = BMR × 活动系数：`sedentary 1.2 / light 1.375 / moderate 1.55 / active 1.725`。
- **每日推荐摄入** = `max(1200, TDEE + Δ)`，Δ：减脂 `−400`、维持 `0`、增肌 `+250`。
- **运动消耗** = `MET × 体重(kg) × 时长(h)`。
- **食物营养** = 食物每 100 g 数值 × 克数 / 100。
- **每日上限 / 目标**（简化自中国居民膳食指南成人参考）：钠 ≤ 2000 mg、添加糖 ≤ 50 g、膳食纤维 ≥ 25 g、蛋白质目标 = 体重 × 1.0 g（维持）/ 1.2 g（减脂或增肌）；脂肪供能比 20%–30% 为宜。
- **综合健康评分（0–100，仅在有档案时计算）**：热量 30 + 蛋白质 15 + 脂肪供能比 10 + 钠 15 + 糖 10 + 纤维 10 + 运动 10，逐项按阈值给分，明细随看板接口返回。

## 7. 接口契约（JSON；错误统一为 `{"error":{"code","message","field?"}}`）

| 方法 | 路径 | 鉴权 | 请求 | 成功响应 |
|---|---|---|---|---|
| GET | `/health` | 否 | — | `200 {"status":"ok","db":"ok","version","uptime_s","time"}`；数据库异常 `503 {"status":"error"}` |
| POST | `/api/auth/register` | 否 | `{email,password}` | `201 {user:{id,email}}` + Set-Cookie；邮箱重复 `409 EMAIL_EXISTS`；弱密码 `400 VALIDATION_ERROR` |
| POST | `/api/auth/login` | 否 | `{email,password}` | `200 {user}` + Set-Cookie；`401 INVALID_CREDENTIALS` |
| POST | `/api/auth/logout` | 是 | — | `200 {ok:true}`，删除会话并清 Cookie |
| GET | `/api/me` | 是 | — | `200 {user,profile,metrics}`（`metrics` 含 `bmi,bmr,tdee,target_intake,protein_target_g`；无档案为 `null`） |
| PUT | `/api/profile` | 是 | `{gender,age,height_cm,weight_kg,body_fat_pct?,waist_cm?,activity_level,goal,target_weight_kg?,target_body_fat_pct?}` | `200 {profile,metrics}`，并写入 / 更新当日 `body_metrics` |
| GET | `/api/foods?q=` | 是 | — | `200 {items[]}`，按名称模糊匹配，最多 50 条 |
| GET | `/api/exercises?q=&category=` | 是 | — | `200 {items[]}` |
| GET | `/api/meals?date=` | 是 | — | `200 {date,items[],totals}`，`totals` 为当日各营养素合计 |
| POST | `/api/meals` | 是 | `{date?,meal,foodId,grams}` | `201 {item}`；未知食物 `404 FOOD_NOT_FOUND`；参数非法 `400` |
| DELETE | `/api/meals/:id` | 是 | — | `200 {ok:true}`；不存在或非本人 `404 NOT_FOUND` |
| GET | `/api/exercise-logs?date=` | 是 | — | `200 {date,items[],total_kcal,total_minutes}` |
| POST | `/api/exercise-logs` | 是 | `{date?,exerciseId,minutes,period?}` | `201 {item}`；无档案 `400 PROFILE_REQUIRED` |
| DELETE | `/api/exercise-logs/:id` | 是 | — | `200 {ok:true}`；不存在或非本人 `404 NOT_FOUND` |
| GET | `/api/dashboard?days=7&date=` | 是 | `days ∈ {7,30,90}` | `200`：`range{days,from,to}`、`daily[{date,intake_kcal,burn_kcal,exercise_min,target_kcal}]`、`day{intake_kcal,burn_kcal,target_kcal,macros{protein_g,carbs_g,fat_g,protein_pct,carbs_pct,fat_pct},nutrients{sodium_mg,sugar_g,fiber_g,protein_g},limits{...},score,score_parts,exercise_min}`、`heatmap[{date,minutes,level}]`、`body[{date,weight_kg,body_fat_pct}]`、`insights[{level,text}]`、`llm{enabled,used,fallback}`；无档案时 `day.score=null` 且 `insights` 提示先完善档案 |

输入校验约定：邮箱格式合法；密码 8–72 位且同时含字母和数字；年龄 10–100；身高 100–250 cm；体重 25–300 kg；体脂率 3–70%；腰围 30–200 cm；食物克数 1–2000 g；运动时长 1–600 min；日期必须为 `YYYY-MM-DD` 且合法。非法输入一律 `400 VALIDATION_ERROR`，不落库。

## 8. 非功能要求

- 安全：`scrypt` 加盐存密码；会话仅存哈希；安全响应头（`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、CSP）；请求体上限 64 KB；前端不含任何密钥。
- 错误处理：API 未知路由 → `404` JSON；页面未知路径 → 404 页面；未捕获异常 → 500 页面 / `500 INTERNAL_ERROR`，不向前端泄露堆栈。
- 日志：每条请求输出一行 JSON（时间、request_id、method、path、status、duration_ms、user_id）；`/health` 做数据库探活。
- 可测试性：`createApp({dbPath, env, llmFetcher})` 返回 `server`，测试使用临时数据库与随机端口（`PORT=0`），互不污染。

## 9. 任务清单（≥ 6 个可验证小任务）

| 编号 | 可验证小任务 | 验收标准 | 对应报告 |
|---|---|---|---|
| T1 | 工程骨架与配置 | `npm start` 可启动，`/health` 返回 `{"status":"ok"}`；`.env.example` 存在且 `.env` 被 `.gitignore` 忽略 | 3.1 / 8.1 |
| T2 | 健康计算核心 | 男 25 岁 178 cm 80 kg 中等活动：BMR=1792.5、TDEE≈2778.38；女 30 岁 165 cm 60 kg 久坐：BMR≈1320.25；70 kg 跑步 MET 8.0 30 分钟 = 280 kcal | 4.1 |
| T3 | 注册、登录、登出与会话 | 注册 201 并带 Cookie；弱密码 / 重复邮箱 400 / 409；错误密码 401；登出后 `/api/me` 返回 401 | 5.1 |
| T4 | 健康档案与能量指标 | `PUT /api/profile` 返回与 T2 一致的 BMR / TDEE / 推荐摄入；非法身高（50 cm）返回 400；写入当日 body_metrics | 4.1 / 5.3 |
| T5 | 饮食日志与营养换算 | 录入米饭 100 g → 116 kcal；改 200 g → 232 kcal；`GET /api/meals?date=` 合计等于明细之和 | 5.1 |
| T6 | 运动日志与消耗 | 录入跑步 30 分钟 → 280 kcal；无档案时返回 `PROFILE_REQUIRED`；删除后列表为空 | 5.1 |
| T7 | 数据隔离与越权拦截 | 用户 B 列表看不到用户 A 的记录；B 删除 A 的饮食 / 运动记录返回 404 且 A 的记录仍在；B 的看板不含 A 的数据 | 8.2 |
| T8 | 看板聚合、洞察与 LLM 降级 | 录入三餐后 `daily` 合计一致、`score ∈ [0,100]`、钠超标时 `insights` 出现「钠」相关建议；LLM 请求失败 / 超时时接口仍 200 且 `llm.fallback=true`；未知 API 返回 404 JSON | 5.1 / 7.3 |

## 10. 迭代纪律

1. 每个任务先写（或先改）测试，再写实现，测试转绿后单独提交，提交信息带任务号（如 `feat(T5): 饮食日志与营养换算`）。
2. `AI_LOG.md` 每个迭代轮次结束立即记录：上下文、提示词、AI 输出要点、采纳 / 修改 / 放弃与原因；真实翻车（测试捕获）原样保留失败输出与修复提交。
3. 种子数据仅用于演示与验收：`npm run seed` 生成演示账号 `demo@jianji.app / Demo@12345` 与最近 14 天饮食、运动、体重记录，均为真实写入 SQLite 的数据，不是前端写死。
4. 任何密钥、数据库口令、`.env` 一律不进仓库、不进前端。
