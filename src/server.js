import { createApp } from './app.js';

const app = createApp();
const { port, host } = app.config;

app.server.on('error', (err) => {
  console.error(`[jianji] 启动失败：${err.message}`);
  process.exit(1);
});

app.server.listen(port, host, () => {
  console.log(`[jianji] 健迹服务已启动：http://localhost:${port}`);
  console.log(`[jianji] 健康检查：http://localhost:${port}/health`);
  console.log(`[jianji] 数据库文件：${app.config.dbPath}`);
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[jianji] 收到 ${signal}，正在关闭服务…`);
  app.server.close(() => {
    app.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
