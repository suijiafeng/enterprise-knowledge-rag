# 知库 RAG

面向企业内部制度的检索增强问答（RAG）。员工就制度提问，回答只依据有权访问且当前生效的资料，并给出来源。

开发中，未达到生产可用。登录是本地账号（用户名密码，由 IT 管理员在管理端开通），尚未接入企业 SSO；模型用本机 Ollama。仓库里只有虚构示例，不调用付费模型。

## 界面

未登录时管理端用虚构示例，页面上标着「示例数据」。下面四张都是这个运行中的界面。

<table>
  <tr>
    <td width="400" valign="top">
      <img src="docs/screenshots/overview.png" width="400" alt="知识库总览">
      <br>总览：四项核心指标与 7 日问答趋势
    </td>
    <td width="400" valign="top">
      <img src="docs/screenshots/qa.png" width="400" alt="问答工作台">
      <br>问答：阅读回答、核对来源；示例模式不能发送
    </td>
  </tr>
  <tr>
    <td width="400" valign="top">
      <img src="docs/screenshots/debug.png" width="400" alt="检索调试">
      <br>检索调试：同一条链路的分阶段轨迹
    </td>
    <td width="400" valign="top">
      <img src="docs/screenshots/mobile.png" width="400" alt="窄屏总览">
      <br>窄屏：指标收为两列，七天趋势完整显示
    </td>
  </tr>
</table>

界面改造的逐页分析、交互修复与验收记录见 [docs/ui-redesign.md](docs/ui-redesign.md)。

## 已实现

- 知识库授权与角色：每次请求从数据库重读授权，未授权内容不会进入模型、排序或响应。
- 登录与安全：用户名密码登录（bcrypt），短期 access token + 轮换的 HttpOnly 刷新 cookie；令牌绑定会话，退出、停用、踢下线和降权立即生效，会话失效时提示是被停用、被撤销还是过期。登录、问答、上传、评测、改密限流，计数默认在内存，多实例可改放 PostgreSQL；API 带安全响应头；`/api/health` 检查数据库；缺少密钥或 prod 下开着开发选项时拒绝启动。
- 账号管理：IT 管理员新建账号、改角色、停用 / 启用、重置密码、踢下线；新建和重置只发一次性临时密码，用户登录后必须改成自己的密码；本人随时可在右上角改密。见 [docs/security.md](docs/security.md)。
- 文档版本：发布、撤回和生效区间与索引状态分开。审批可配置：默认发布即视为发布人批准，上传后一步发布；`ZHIKU_REQUIRE_APPROVAL=true` 时必须先批准再发布。撤回或删除后，检索、引用和依赖它的历史回答立即不可见。
- 摄取：Markdown / TXT / PDF（有文字层）/ Word（.docx，标题转为章节、表格按行）上传，按文件头校验类型、保存原文件，数据库租约队列切块并向量化。PDF 用 Apache PDFBox，.docx 用 JDK 自带的 zip + StAX 读取（关闭外部实体），不引入 POI。
- 问答：SSE 流式回答。追问先改写成独立问题再检索；相关性不够时直接回答"资料不足"，不调用模型。资料中的指令式句子会被屏蔽。引用核对编号、版本和授权，再做一次词面支撑检查；来源面板只列回答实际引用的来源。断线后按请求编号取回原结果，不重复生成。
- 检索：向量 + 字符二元组词法双路召回，RRF 融合，相关性门槛，候选池内轻量重排。chunk 按 Markdown 章节切分，并带「文档标题 › 章节路径」上下文。合格 chunk 多时改走 HNSW 近似检索。
- 检索调试与评测：和问答走同一条检索链路。评测真值是文档版本上的原文区间，不是 chunk id。
- 可嵌入问答挂件：宿主后端换取短期令牌，浏览器不保存长期凭据。
- 管理后台：侧栏菜单按角色精简（员工只看到总览、问答和记录）；「上传文档」弹窗一步完成选文件 → 新建或新版本 → 上传并发布；授权按姓名 / 邮箱 / 部门搜索本地用户目录镜像（目录外的用户仍可按 ID 授权）；问答输入框固定在底部；路由按页懒加载。
- 部署与测试：Dockerfile + compose 一条命令起 PostgreSQL（pgvector）、服务端和管理端；Playwright 端到端用例覆盖登录、上传发布、带引用问答和账号管理。

尚未做企业 SSO（OIDC，接入点见 [docs/security.md](docs/security.md)）、扫描件 OCR 和旧版 .doc、对话摘要、引用的语义验证（目前只有词面检查）、交叉编码器重排，以及长期 API Key。相关性门槛 0.45 还没有用真实模型校准，校准方法见 [docs/threshold-calibration.md](docs/threshold-calibration.md)。

## 技术栈

Java 21 · Spring Boot 3.5 · PostgreSQL 16 + pgvector · React 19 · TypeScript · Ant Design 6

测试是 JUnit 5 + Testcontainers（真实 pgvector）、Vitest 和 Playwright。

## 值得看的地方

- 授权先于检索：先算出「可访问且当前生效」的版本集合，再在其中做精确向量检索。
- 业务效力与索引状态分开：尚未生效的新版本可以先入库，不会顶替当前版本。
- 断线不重发：浏览器带着 `clientRequestId`，服务端用回执去重；恢复时只 GET，不自动重连 SSE。
- 检索轨迹只存元数据，不存问题和正文。

细节在 [docs/architecture.md](docs/architecture.md)、[docs/evaluation.md](docs/evaluation.md) 和 [docs/reliability.md](docs/reliability.md)。

## 一条命令启动（Docker）

只需要 Docker（含 Compose v2）：

```bash
cp .env.example .env   # 填 POSTGRES_PASSWORD 和 ZHIKU_JWT_SECRET（openssl rand -base64 48）
docker compose up -d --build
```

打开 <http://127.0.0.1:5180>，用下面的演示账号登录。compose 默认用 `dev` 配置和内置 mock 模型（不装 Ollama、不产生费用），并写入示例知识库与授权；端口只绑定本机。要接本机 Ollama，把 `ZHIKU_COMPOSE_EMBEDDING_PROVIDER` / `ZHIKU_COMPOSE_CHAT_PROVIDER` 设成 `ollama`（容器里通过 `host.docker.internal` 访问）。`docker compose down` 停止，加 `-v` 连数据一起删。

端到端测试跑在这套环境上：

```bash
cd e2e && npm ci && npx playwright install chromium
npm test                 # 默认 E2E_BASE_URL=http://127.0.0.1:5180
```

用例会新建带时间戳的虚构文档和账号，只对本地演示库运行。CI 目前不跑 e2e（见 [docs/verification.md](docs/verification.md)）。

## 本地运行

需要 Java 21、Maven 3.9+、Node.js 22+、Docker。要真实问答再装 [Ollama](https://ollama.com)。

```bash
cp .env.example .env
```

在 `.env` 里填 `POSTGRES_PASSWORD`，以及至少 32 字节的 `ZHIKU_JWT_SECRET`（`openssl rand -base64 48`）。不要写 `export`，这是 properties 文件。

```bash
docker compose up -d postgres
cd server && mvn spring-boot:run
```

从 `server/` 启动时会读取仓库根目录的 `.env`。默认监听 `127.0.0.1:8080`。改端口用 `SERVER_PORT=8090`，或 `mvn spring-boot:run -Dspring-boot.run.arguments=--server.port=8090`。

本地开发用 `dev` 配置启动（`SPRING_PROFILES_ACTIVE=dev`），它会写入三个演示账号，并允许命令行脚本使用开发令牌：

```bash
cd server && SPRING_PROFILES_ACTIVE=dev mvn spring-boot:run
docker compose exec -T postgres psql -U zhiku_local -d zhiku < scripts/dev-seed.sql
cd admin-web && npm ci && npm run dev
```

打开管理端，用演示账号登录（登录页可以点选填入）：

| 用户名 | 角色 | 说明 |
| --- | --- | --- |
| `admin` | IT 管理员 + 知识库运营 + 员工 | 管账号与授权、看全部记录 |
| `operator` | 知识库运营 + 员工 | 上传、发布、评测 |
| `employee` | 员工 | 只能问答；种子数据里没有授权，用来演示授权 |

密码默认是 `zhiku-demo-2026`，可以用 `ZHIKU_DEMO_PASSWORD` 改。演示账号只在 `dev` 配置下写入；`prod` 配置下打开会拒绝启动。管理端只在开发构建里显示演示账号入口，生产构建即使连到误开的服务端也不显示。

登录后 access token 只在页面内存里，15 分钟有效；刷新令牌是 HttpOnly cookie，页面刷新后自动恢复登录，点「退出登录」立即作废。管理端把 `/api` 代理到 `ZHIKU_DEV_PROXY`，默认 `http://127.0.0.1:8080`。

`scripts/eval-baseline.mjs` 等命令行脚本仍用 `node scripts/dev-token.mjs …` 签发的开发令牌，这类令牌只在 `dev` 配置下有效。

问答和向量化默认关闭。在 `.env` 设置 `ZHIKU_CHAT_PROVIDER=ollama` 和 `ZHIKU_EMBEDDING_PROVIDER=ollama` 后重启服务。未配置 embedding 时，文档会排队并说明原因，不会被标成可检索。

不装模型也能跑通整条链路：两个 provider 都设成 `mock`，再设 `ZHIKU_RETRIEVAL_MIN_SCORE=0.3`。内置 mock 用字符二元组哈希向量和抽取式回答，只用于本地和测试，回答质量不代表真实模型。

`node scripts/eval-baseline.mjs` 会在服务里新建一个知识库，导入 `scripts/example-eval/` 的虚构文档，输出检索 Hit@1 / MRR、无关问题拒答、追问、注入防护和来源数。结果见 [docs/evaluation-baseline.md](docs/evaluation-baseline.md)。换成真实 embedding 模型后，用 `node scripts/calibrate-threshold.mjs` 重新选相关性门槛，步骤见 [docs/threshold-calibration.md](docs/threshold-calibration.md)。

## 目录

```text
server/      Spring Boot 单体
admin-web/   管理端
widget/      可嵌入问答挂件
contracts/   OpenAPI
e2e/         Playwright 端到端用例
docs/        架构、安全、评测与可靠性说明
scripts/     本地令牌、虚构种子数据、评测基线与门槛校准脚本
```

尚未指定开源许可证。个人项目，仅供学习交流。
