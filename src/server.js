const app = require('./app');
const config = require('./config');
const mongoose = require('./db/mongoose');
const redis = require('./db/redis');
const logger = require('./utils/logger');

async function startServer() {
  try {
    console.log('\n' + '='.repeat(60));
    console.log('  多语言翻译项目协作与术语管理平台');
    console.log('  Translation Collaboration Platform API');
    console.log('='.repeat(60) + '\n');

    await mongoose.connect();
    console.log('✓ MongoDB 连接成功');

    await redis.connect();
    console.log('✓ Redis 连接成功');

    const server = app.listen(config.port, () => {
      console.log(`✓ 服务启动成功`);
      console.log(`  - 环境: ${config.env}`);
      console.log(`  - 端口: ${config.port}`);
      console.log(`  - API:  http://localhost:${config.port}/api`);
      console.log(`  - 健康: http://localhost:${config.port}/health`);
      console.log('\n' + '='.repeat(60) + '\n');
    });

    const shutdown = async (signal) => {
      console.log(`\n收到 ${signal} 信号，正在关闭服务...`);
      server.close(async () => {
        try {
          await mongoose.disconnect();
          await redis.disconnect();
          console.log('所有连接已关闭');
          process.exit(0);
        } catch (err) {
          console.error('关闭过程出错:', err);
          process.exit(1);
        }
      });

      setTimeout(() => {
        console.error('强制超时退出');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

  } catch (error) {
    console.error('✗ 服务启动失败:', error.message);
    console.error(error.stack);
    logger.error('Server startup failed:', error);
    process.exit(1);
  }
}

startServer();
