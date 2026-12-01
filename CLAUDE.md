# CLAUDE.md

本文件为 Claude Code (claude.ai/code) 提供操作本代码仓库的指导。

## 项目概述

这是一个 HSK（汉语水平考试）学习系统，支持手写练习、听写测验和汉字识别。

**技术架构：**
- 前端：原生 HTML/CSS/JS（单页应用）
- 后端：Node.js `http` 模块（无框架）
- OCR：通过独立 Docker 容器运行 PaddleOCR
- 数据库：SQLite（默认）或 PostgreSQL（通过 `DATABASE_URL` 环境变量配置）

## 常用命令

**开发：**
```bash
# 安装依赖
npm install

# 启动本地开发服务器（默认使用 SQLite）
npm start

# 从源文件生成 HSK 数据
npm run data:hsk

# 多智能体协调规划
npm run agents:plan -- --title "任务标题" --details "详细描述"
```

**测试：**
```bash
# 运行各类测试
npm run test:agents       # 智能体协调器测试
npm run test:recognition  # 识别核心算法测试
npm run test:submissions  # 提交/判题测试
npm run test:ocr-api      # OCR 代理测试
npm run test:e2e          # Playwright 端到端测试
```

**Docker Compose：**
```bash
# 启动完整栈（Postgres + OCR 服务）
docker compose up -d --build

# 查看日志
docker compose logs -f app
```

## 高层代码架构

**认证与角色：**
- 通过 `Authorization` 头部的 Bearer Token 认证
- 三种角色：`admin`（管理员）、`parent`（父母）、`child`（孩子）
- 父母-孩子关联通过 `linkedParentUsername`/`linkedChildren` 实现
- 会话有效期：30 天

**数据库抽象层：**
- `server.js` 通过环境检测支持双数据库
- `USE_POSTGRES` 标志在 SQLite（`node:sqlite`）和 PostgreSQL（`pg` 模块）之间切换
- 关键函数：`loadDb()`、`saveDb()`、`ensureDbFile()`
- 提交记录（submissions）与核心状态分开存储（支持从旧版 JSON 迁移）

**识别核心（`recognition-core.js`）：**
- 可配置评分层级：`simple`（简单）、`medium`（中等）、`complex`（复杂）
- 三种引擎评分：`overlap`（重叠）、`projection`（投影）、`grid`（网格）
- 分层阈值，对不确定结果设置重试区间
- 支持 ML 融合及回退逻辑
- 关键导出函数：`decideRecognition()`、`computeQuantileThresholds()`、`resolveTier()`

**OCR 服务集成：**
- Node.js 应用通过 `fetchOcrService()` 代理到 PaddleOCR 容器
- 端点：`/ocr/recognize`、`/ocr/judge`、健康检查
- 超时：30 秒（可通过 `OCR_SERVICE_TIMEOUT_MS` 配置）
- 默认 URL：`http://192.168.1.33:8788`（通过 `OCR_SERVICE_URL` 覆盖）

**多智能体协调器（`scripts/agent-coordinator.js`）：**
- 定义智能体类型：`task-intake`（任务接收）、`data`（数据）、`model`（模型）、`evaluation`（评估）、`product`（产品）、`backend`（后端）、`frontend`（前端）、`ops`（运维）、`delivery`（交付）
- 意图分类：`handwriting-accuracy`（手写准确度）、`feature-delivery`（功能交付）、`ops-reliability`（运维可靠性）、`generic`（通用）
- 工作流定义将意图映射到智能体序列

## 关键环境变量

```bash
# 服务器
HOST=0.0.0.0
PORT=8787

# 数据库（默认 SQLite，可选 Postgres）
DB_PATH=data/server_db.sqlite
DATABASE_URL=postgresql://user:pass@host/db
PGSSL=disable

# OCR 服务
OCR_SERVICE_URL=http://ocr-service:8788
OCR_SERVICE_TIMEOUT_MS=30000

# 功能开关
RECOGNITION_V2_ENABLED=1
```

## 重要文件位置

- `server.js` - 后端主入口、API 路由、数据库抽象层
- `app.js` - 前端单页应用逻辑（文件较大，按功能分块）
- `recognition-core.js` - 手写识别评分算法
- `data/hsk_chars_1_6.json`、`data/hsk_words_1_6.json` - HSK 词汇数据
- `scripts/agent-coordinator.js` - 多智能体任务规划
- `tests/` - Node 测试运行器和 Playwright 端到端测试
