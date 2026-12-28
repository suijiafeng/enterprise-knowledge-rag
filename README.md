# 知库 RAG

员工可以用知库查询企业制度，打开引用核对原文和版本。检索范围限于当前账号有权查看且已生效的资料。找不到足够的依据时，系统会提示「资料不足」。

项目仍在开发，示例资料均为虚构内容。IT 管理员在管理端开通本地账号，暂未接入企业 SSO。Docker 演示环境默认使用内置模拟模型，也可接入本机 Ollama。

## 示例数据

未登录时可浏览示例页面，不能提交问题。

<details>
<summary>查看知识库总览、问答引用和检索调试</summary>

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

</details>

界面改造的逐页分析、交互修复与验收记录见 [docs/ui-redesign.md](docs/ui-redesign.md)。

## 哪些资料能用于回答

1. **授权**　每次请求从数据库读取授权。员工可访问总览、问答和记录。运营人员负责文档和评测，IT 管理员负责账号和授权。
2. **上传与发布**　支持 Markdown、TXT、有文字层的 PDF 和 DOCX。系统检查文件头、保存原件，再由数据库租约队列分段并生成向量。默认发布人同时批准文档，设置 `ZHIKU_REQUIRE_APPROVAL=true` 后必须先批准再发布。
3. **版本选择**　生效区间和索引状态分别记录。新版本可以提前建索引，生效前仍使用当前版本。撤回或删除资料后，相关引用和依赖该资料的历史回答也会隐藏。
4. **检索**　追问会改写为独立问题。系统在合格版本内分别进行向量检索和字符二元组词法检索，再用 RRF 合并结果、过滤低相关片段并重排。调试与评测共用这套逻辑。评测依据是特定文档版本中的原文区间。
5. **引用**　生成前会屏蔽资料中的指令式语句。系统检查引用编号、版本和权限，并提示原文能否从字面支持回答。语义准确性仍需人工核对。来源面板仅列出实际引用的资料。

问答通过 SSE 流式返回。服务端按 `clientRequestId` 去重，断线后浏览器用 GET 取回原结果。检索轨迹只存元数据，不保存问题和正文。嵌入式挂件由宿主后端换取短期令牌。

## 账号和部署

密码用 bcrypt 存储。新账号和重置密码使用一次性临时密码，首次登录必须修改。账号停用、撤销会话和降权立即生效。登录、问答、上传、评测和改密均有限流，计数默认保存在内存，多实例可改用 PostgreSQL。

`/api/health` 检查数据库连接。缺少必要密钥或在生产环境开启开发选项时，服务会拒绝启动。详见 [安全配置](docs/security.md)。

## 技术选型与限制

- 后端使用 Java 21、Spring Boot 3.5 和 PostgreSQL 16 + pgvector。PDF 由 PDFBox 解析，DOCX 用 JDK ZIP 和 StAX 读取，按标题分章节、按行处理表格。暂不支持扫描件 OCR 和旧版 DOC。
- 管理端使用 React 19、TypeScript 和 Ant Design 6。测试工具包括 JUnit 5、Testcontainers、Vitest 和 Playwright。
- 尚未实现对话摘要、交叉编码器重排和长期 API Key。默认向量相似度阈值 0.45 尚未用真实模型校准，参见[阈值校准](docs/threshold-calibration.md)。

[检索架构](docs/architecture.md) · [评测方法](docs/evaluation.md) · [断线恢复](docs/reliability.md)

## Docker 演示环境

安装 Docker 和 Compose v2 后，先复制配置文件并填写两个密钥。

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

需要 Java 21、Maven 3.9+、Node.js 22+、Docker。如需使用本地模型，再安装 [Ollama](https://ollama.com)。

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

本地使用模拟模型时，两个 provider 都设成 `mock`，再设 `ZHIKU_RETRIEVAL_MIN_SCORE=0.3`。内置 mock 用字符二元组哈希向量和抽取式回答，只用于本地和测试，回答质量不代表真实模型。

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
