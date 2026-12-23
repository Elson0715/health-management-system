#!/usr/bin/env python3
"""健迹 · 部署 Webhook 接收器（Python 3 标准库，无第三方依赖）

链路：GitHub Actions 的 deploy job（仅 main 且 lint/test/build 全部通过）
      POST <DEPLOY_WEBHOOK_URL>  →  本服务校验 token  →  同步执行 ops/deploy.sh
      （git fetch/reset 最新 main → docker build → 重建容器 → 本地 /health 探活）。

环境变量（/etc/jianji-webhook.env，权限 600）：
  WEBHOOK_TOKEN   必填，随机长字符串；缺失则拒绝启动
  WEBHOOK_PORT    默认 9090
  REPO_DIR        默认 /opt/jianji-health

接口：
  GET  /health                 → {"status":"ok","service":"jianji-webhook"}
  POST /deploy?token=<TOKEN>   → 执行部署，成功 200 {"ok":true,...}，失败 500
"""
import hmac
import json
import os
import re
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

TOKEN = os.environ.get("WEBHOOK_TOKEN", "").strip()
PORT = int(os.environ.get("WEBHOOK_PORT", "9090"))
REPO_DIR = os.environ.get("REPO_DIR", "/opt/jianji-health")
DEPLOY_SCRIPT = os.path.join(REPO_DIR, "ops", "deploy.sh")
MAX_BODY = 8192
DEPLOY_TIMEOUT = 420  # 秒；首次构建可能较慢
_lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    server_version = "jianji-webhook/1.0"

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/health":
            self._json(200, {"status": "ok", "service": "jianji-webhook"})
        else:
            self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/deploy":
            self._json(404, {"ok": False, "error": "not found"})
            return
        token = (parse_qs(url.query).get("token") or [""])[0]
        if not hmac.compare_digest(token, TOKEN):
            self._json(403, {"ok": False, "error": "forbidden"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        raw = self.rfile.read(min(max(length, 0), MAX_BODY)) if length > 0 else b""
        try:
            payload = json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            payload = {}
        ref = str(payload.get("ref", ""))[:64]
        if not _lock.acquire(blocking=False):
            self._json(409, {"ok": False, "error": "deploy already running"})
            return
        started = time.time()
        try:
            proc = subprocess.run(
                ["bash", DEPLOY_SCRIPT],
                cwd=REPO_DIR,
                capture_output=True,
                text=True,
                timeout=DEPLOY_TIMEOUT,
                env={**os.environ, "REPO_DIR": REPO_DIR},
            )
            duration_ms = int((time.time() - started) * 1000)
            lines = (proc.stdout + "\n" + proc.stderr).strip().splitlines()
            tail = lines[-20:]
            ok = proc.returncode == 0
            self._json(
                200 if ok else 500,
                {"ok": ok, "ref": ref, "duration_ms": duration_ms, "log": tail if ok else tail[-12:]},
            )
        except subprocess.TimeoutExpired:
            self._json(504, {"ok": False, "error": "deploy timeout"})
        finally:
            _lock.release()

    def log_message(self, fmt, *args):
        # 访问日志不记录 query string，避免 WEBHOOK_TOKEN 落到 journal
        msg = re.sub(r"(token=)[^&\s\"]*", r"\1***", fmt % args)
        print("[webhook] " + msg, flush=True)


if __name__ == "__main__":
    if not TOKEN:
        raise SystemExit("WEBHOOK_TOKEN 未配置，请检查 /etc/jianji-webhook.env")
    print(f"jianji-webhook listening on 0.0.0.0:{PORT} (repo={REPO_DIR})", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
