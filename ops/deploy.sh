#!/usr/bin/env bash
# 健迹 · 服务器端部署脚本
# 由 ops/webhook-server.py 在收到 GitHub Actions deploy 请求后执行，
# 也可在服务器上手动执行：bash /opt/jianji-health/ops/deploy.sh
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/jianji-health}"
BRANCH="${DEPLOY_BRANCH:-main}"
DATA_DIR="${DATA_DIR:-/opt/jianji-data}"
IMAGE="${IMAGE:-jianji-health:latest}"
CONTAINER="${CONTAINER:-jianji}"
APP_PORT="${APP_PORT:-3000}"

log() { echo "[deploy $(date '+%F %T')] $*"; }

cd "$REPO_DIR"
log "fetch origin/$BRANCH (head before: $(git log --oneline -1))"
git fetch --prune origin "$BRANCH"
git checkout -q -B "$BRANCH" "origin/$BRANCH"
log "head after : $(git log --oneline -1)"

log "docker build $IMAGE"
docker build -q -t "$IMAGE" .

mkdir -p "$DATA_DIR"
log "recreate container $CONTAINER"
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$CONTAINER" --restart=always -p "${APP_PORT}:3000" \
  -v "${DATA_DIR}:/data" \
  -e NODE_ENV=production -e DB_PATH=/data/jianji.db -e TZ=Asia/Shanghai \
  "$IMAGE" >/dev/null

log "wait for /health"
ok=0
for i in $(seq 1 30); do
  if curl -fsS -m 2 "http://127.0.0.1:${APP_PORT}/health" 2>/dev/null | grep -q '"status":"ok"'; then
    ok=1; log "health ok (attempt $i)"; break
  fi
  sleep 1
done
if [ "$ok" != "1" ]; then
  log "ERROR: /health 30 秒内未返回 ok，部署失败"
  exit 1
fi

# 幂等灌入演示数据（首次部署或空库时保证演示账号可用；已有数据不会重复或丢失）
docker exec "$CONTAINER" node --disable-warning=ExperimentalWarning scripts/seed.mjs >/dev/null 2>&1 || true
log "done"
