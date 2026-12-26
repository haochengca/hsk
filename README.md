# HSK 学习与默写系统

这是一个面向家庭与教学场景的 HSK 学习网站，支持汉字学习、词汇学习、写字练习、默写测验、错题回流和管理员维护。

## 项目概览

- 前端：原生 HTML / CSS / JavaScript
- 后端：Node.js `http` 服务
- OCR：PaddleOCR 3.x，推荐通过独立容器部署
- 持久化：未配置 `DATABASE_URL` 时使用 SQLite；配置后切换到 Postgres
- 运行环境：Node.js `>=22`
- 默认管理员账号：`admin / admin123`

## 目录说明

- [app.js](./app.js)：前端主逻辑
- [server.js](./server.js)：后端入口
- [data](./data)：HSK 数据源、生成结果与默认 SQLite 数据文件
- [scripts](./scripts)：数据生成与开发辅助脚本
- [tests](./tests)：Node 测试与 Playwright E2E
- [docker-compose.yml](./docker-compose.yml)：本地 Docker Compose 部署入口
- [docker/paddle-ocr/Dockerfile](./docker/paddle-ocr/Dockerfile)：OCR 容器构建文件

## 启动方式总览

### 1. 本地 Node.js 启动

适合前端开发、后端调试或不需要容器时使用。

```bash
npm install
npm start
```

- 默认地址：`http://127.0.0.1:8787`
- 默认使用 SQLite：`data/server_db.sqlite`
- 默认 OCR 地址：`http://192.168.1.33:8788`

说明：

- `192.168.1.33` 是当前 Docker 宿主机在局域网中的地址
- 这个地址用于非容器方式运行 `npm start` 时，让本地 Node 服务访问运行在 Docker 宿主机上的 OCR 容器
- 如果你的 Docker 宿主机地址不是 `192.168.1.33`，请按实际地址覆盖 `OCR_SERVICE_URL`

如果你本地 OCR 服务不在默认地址，可手动覆盖：

```bash
OCR_SERVICE_URL=http://127.0.0.1:8788 npm start
```

### 2. Docker Compose 启动

适合本地完整运行整套服务，也是推荐的部署演练方式。

```bash
docker compose up -d --build
```

启动后默认会同时运行 5 个容器：

- `app`：Node.js 主站与业务 API
- `postgres`：Postgres 16
- `ocr-service`：PaddleOCR 手写识别服务
- `cloudflared`：Cloudflare Tunnel 外网穿透（见下文「外网穿透」）
- `tunnel-notify`：外网地址变化通知（见下文「地址变化通知」）

默认访问地址：

- Web / API：`http://127.0.0.1:8787`
- 应用健康检查：`http://127.0.0.1:8787/api/health`
- OCR 健康检查：`http://127.0.0.1:8788/health`

完整步骤、排障与环境变量说明见：

- [Docker Compose 部署说明](./docs/DEPLOY_PADDLEOCR_DOCKER.md)

## Docker Compose 部署重点

### 依赖要求

- Docker Engine 24+
- Docker Compose v2+
- 首次拉起 OCR 容器时需可联网下载模型

### 一条命令启动

```bash
docker compose up -d --build
```

### 停止与查看日志

```bash
docker compose ps
docker compose logs -f app
docker compose logs -f ocr-service
docker compose down
```

### 默认容器内环境变量

`docker-compose.yml` 已为 `app` 容器设置：

```bash
HOST=0.0.0.0
PORT=8787
DB_PATH=/app/data/server_db.sqlite
DATABASE_URL=postgresql://hsk:hsk_password@postgres:5432/hsk
PGSSL=disable
OCR_SERVICE_URL=http://ocr-service:8788
OCR_SERVICE_TIMEOUT_MS=30000
RECOGNITION_V2_ENABLED=1
```

这意味着：

- `app` 容器默认连接同一套 Compose 中的 `postgres`
- `app` 容器默认通过内部服务名 `ocr-service` 调用 OCR
- 即使保留了 `DB_PATH`，在 Compose 场景下主库仍优先使用 Postgres

### 常用可覆盖变量

可在命令前临时传入，或写入项目根目录 `.env`：

```bash
POSTGRES_DB=hsk
POSTGRES_USER=hsk
POSTGRES_PASSWORD=your_password
POSTGRES_HOST_PORT=5433
OCR_HOST_PORT=8788
```

示例：

```bash
POSTGRES_PASSWORD=change_me OCR_HOST_PORT=9797 docker compose up -d --build
```

说明：

- Postgres 宿主机映射端口默认是 `5433`
- OCR 宿主机映射端口默认是 `8788`
- `app` 的宿主机映射端口当前固定为 `8787:8787`

### 外网穿透（默认开启）

`docker-compose.yml` 内置了一个 `cloudflared` 服务（Cloudflare Tunnel），随 `docker compose up` 默认一起启动。它不需要公网 IP，也不用在路由器上做端口转发。

```bash
docker compose up -d --build
docker compose logs -f cloudflared
```

`cloudflared` 日志里会打印一个 `https://*.trycloudflare.com` 地址，手机、iPad 或外地电脑打开这个地址即可访问主站。只想临时关掉穿透（主站局域网访问不受影响）：

```bash
docker compose stop cloudflared
```

长期不用外网穿透的话，把 compose 里的 `cloudflared` 服务整段注释或删除即可。

注意事项：

- 这是 Quick Tunnel：地址每次重启容器都会变，适合临时给外网设备访问；要固定地址/自有域名，请改用 Cloudflare Named Tunnel，把 compose 里 `cloudflared` 的 `command` 换成 `tunnel --no-autoupdate run --token ${CLOUDFLARE_TUNNEL_TOKEN}`，并在 `.env` 里填入自己的隧道 token。
- 穿透只转发 `app` 的 8787，Postgres 和 OCR 不会暴露到外网。
- 一旦开启外网访问，主站就等于公开在互联网上：务必先把默认管理员密码 `admin123` 改掉，并给家庭账号设置强密码。

#### 地址变化通知

Quick Tunnel 每次重启地址都会变。`tunnel-notify` 容器会监听 `cloudflared` 的日志，一发现新地址就推送通知，两种渠道二选一（或都填），写在项目根目录 `.env` 里（参考 `.env.example`）：

- **ntfy 推送（推荐）**：手机装 ntfy app（iOS / Android 都有），订阅一个自己起的 topic（起别人猜不到的名字，例如 `hsk-home-随机串`），然后在 `.env` 里填 `NTFY_TOPIC=那个名字`。之后每次生成新地址，手机会收到推送，点开就是新网址。
- **通用 webhook**：在 `.env` 里填 `NOTIFY_WEBHOOK_URL=https://…`，地址变化时会 POST 一段 JSON：`{"url": "新地址", "text": "HSK 外网地址已更新：新地址"}`，可对接自己的脚本或其他通知服务。

两个都不填时，新地址只会打到通知容器的日志里：`docker logs hsk-tunnel-notify`。

注意：`tunnel-notify` 为了读 `cloudflared` 的日志，挂载了宿主机的 `/var/run/docker.sock`，这等于给它宿主机 Docker 的控制权，只适合在自家机器上用。如果以后改用 Named Tunnel（固定地址），这个容器就不需要了，删掉即可。

## 数据与存储

- HSK 源文件位于 `data/hsk_source/L1.txt` 到 `L6.txt`
- 重新生成汉字与词汇数据：

```bash
npm run data:hsk
```

- 未配置 `DATABASE_URL` 时，服务端使用 SQLite，默认文件为 `data/server_db.sqlite`
- 配置 `DATABASE_URL` 后，服务端切换到 Postgres
- 当 Postgres 首次启用且目标库为空时，服务会自动尝试导入旧数据，优先级如下：
  1. `DB_PATH` 指向的 SQLite 文件
  2. `data/server_db.sqlite`
  3. `data/server_db.json`
  4. 默认初始化数据
- `GET /api/health` 会返回当前数据库类型：
  - `db.type = "postgres"` 表示已连接 Postgres
  - `db.type = "sqlite"` 表示仍在使用 SQLite

## 测试命令

```bash
npm run test:agents
npm run test:recognition
npm run test:submissions
npm run test:ocr-api
npm run test:e2e
```

说明：

- 项目当前没有统一的 `npm test`
- E2E 测试依赖 Playwright，并会自行拉起本地服务

## 使用对象

- 孩子：学习汉字、练习书写、进行默写、复习错题
- 父母：查看孩子学习情况、复判默写结果、管理错题本
- 管理员：管理用户、维护学习项、维护提示词与拼音

## 网站主要功能

### 1. 学习

- 支持学习汉字和词汇
- 支持按 HSK 等级筛选
- 可在“全部学习项列表”中按 HSK 等级、列表类型、默写次数、准确率筛选
- 可勾选学习项，用于后续批量演示或开始默写

### 2. 写字练习

- 点击学习列表中的汉字可直接进入写字页演示笔画
- 支持逐字查看、上下切换
- 支持批量演示已选汉字
- 支持在画布上手写并进行智能判定

### 3. 抄书练习

- 把要抄的书（GBK 编码的 `.txt`）放进仓库根目录的 `books/` 文件夹，服务端会自动识别并按书名排序
- 按书中文字的先后顺序逐个抄写，标点只作展示、不参与判定
- 每写完一个字用现有的判定链路（优先 OCR 代理，失败回退本地识别）判定，通过后自动跳到下一个未通过的字
- 抄写结果以小图形式留在原文字右侧，通过打 ✓、未通过打 ✗，形成原文与抄写的对照记录
- 抄写记录（每个字的判定结果与缩略图）保存在服务端，按“账号 + 书本”分开：换设备、换浏览器登录同一账号都能接着抄，家长也能在自己的“记录”页查看孩子的抄写对照
- 本机还会留一份浏览器缓存，服务端暂时读不到时仍可继续写
- 每页可切换 20 / 40 / 80 字；分页会向前后对齐到句子边界，所以屏幕上看到的原文至少是完整的一整句（长句超过页容量时整句显示）
- 点击原文中的任意字可回到该字重抄
- 刚判定为“很接近”时会要求再抄一遍，这一遍不会覆盖原记录
- 父母账号在“记录”页的“抄写记录”卡片里，可选择孩子和书本，查看已抄/通过/正确率与原文旁的抄写缩略图

### 4. 默写测验

- 支持汉字默写和词汇默写
- 可选择 HSK 等级、默写数量、是否混入错题、是否先预览
- 系统会朗读题目，并显示拼音、释义和提示词
- 词汇默写按单字逐个判定

### 5. 错题本

- 自动收集写错的汉字和词汇
- 支持按 HSK 等级筛选
- 支持设置错题默写数量
- 支持针对错题进行专项复习

### 6. 记录与积分

- 自动记录学习与默写结果
- 统计总次数、正确率、最近学习情况
- 每次正确可累计积分

## 不同角色如何使用

### 孩子账号

1. 注册或登录账号
2. 在“学习”页选择 HSK 等级和学习类型
3. 点击汉字开始学习，或勾选后批量练习
4. 进入“写字”页进行笔画和书写练习
5. 进入“默写测验”进行练习
6. 在“错题本”中反复复习错误内容

### 父母账号

1. 登录父母账号
2. 查看孩子的学习与默写记录
3. 在“默写判定审核”中复判系统结果
4. 在“错题本管理”中查看或调整错题本内容

### 管理员账号

1. 登录管理员账号
2. 在“用户管理”中查看和管理用户
3. 在“错题本管理”中查看用户错题
4. 在“学习项管理”中维护拼音、提示词 1、提示词 2

## 开发辅助能力

项目内置多 Agent 协作规划脚本，可用于复杂任务拆解和协作流程规划。

```bash
npm run agents:plan -- --title "优化手写识别正确率" --details "调整阈值与融合策略"
```

## 更多文档

- [接口文档](./docs/API.md)
- [产品需求文档](./docs/PRD.md)
- [项目进度](./docs/PROGRESS.md)
- [Docker Compose 部署说明](./docs/DEPLOY_PADDLEOCR_DOCKER.md)
- [多 Agent 协作文档](./docs/MULTI_AGENT_COLLAB.md)
