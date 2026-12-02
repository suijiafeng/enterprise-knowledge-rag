# 知库管理端

React + TypeScript strict + Ant Design + Vite。打开后先进入登录页：用户名 + 密码登录（企业 SSO 未接入），也可「以示例数据浏览」。登录失败、被限流（按钮按 `Retry-After` 倒计时）和会话失效（区分账号停用、被撤销、过期）都用顶部 toast 提示，欢迎语用账号显示名；登录页采用深色品牌区与白色表单双栏，窄屏收为单栏，不使用渐变与装饰动画。演示账号只在服务端 `dev` 配置返回 `demoLogin`、且是开发构建（`npm run dev`）时显示；生产构建默认不显示，本地预览需要时构建前设 `VITE_ZHIKU_DEMO_LOGIN=true`。登录并选中知识库后，总览、文档、问答、检索调试、评测、问答记录、用户与权限、系统设置等页面都使用真实接口；已登录但没有可访问的知识库时显示空态，不退回示例数据。侧栏菜单按账号角色精简（只是少显示无权限的页面，权限仍由服务端判定），示例模式显示全部。IT 管理员在「用户与权限 → 账号」开通和管理账号；临时密码登录后会弹出不能关闭的改密框，平时在右上角账号菜单里改密。access token 只保存在页面内存，刷新页面时用 HttpOnly 刷新 cookie 恢复登录。

## 本地运行

要求 Node.js >= 22.12（建议 Node 24 LTS）及 npm。独立安装，不依赖 widget。

```sh
cd admin-web
npm ci
npm run dev
```

打开 Vite 输出的本地地址（默认 http://127.0.0.1:5173）。开发服务器把 /api 代理到 `ZHIKU_DEV_PROXY`，默认 `http://127.0.0.1:8080`。变量可以写在仓库根 `.env`、`admin-web/.env`，或在启动前导出。服务端改了 `--server.port` / `SERVER_PORT` 时，把代理改成同一个地址。服务端无需 CORS。不启动服务端时页面以示例模式运行。

容器镜像：`docker build -t zhiku-admin-web .`，nginx 托管构建产物并把 `/api` 反代到 `server:8080`，响应头与 `vite.config.ts` 的 `SECURITY_HEADERS` 一致（见 `nginx.conf`）。构建参数 `VITE_ZHIKU_DEMO_LOGIN=true` 才会显示演示账号入口。通常用仓库根的 `docker compose up -d --build` 一起启动。

```sh
npm run typecheck
npm test
npm run build
npm run preview
# 聚合验收
npm run check
```

## 目录

- src/App.tsx：导航与页面路由（未登录→示例页面，已登录→实时页面）
- src/api/：HTTP 客户端、SSE 问答流与请求代次
- src/features/：按页面划分的功能代码，`Live*.tsx` 为接真实接口的页面
- `*.test.tsx`：静态渲染与纯函数测试（node 环境）；`*.dom.test.tsx`：happy-dom + Testing Library 交互测试，文件首行 `// @vitest-environment happy-dom` 启用 DOM
- 编码、安全与验收约定以仓库根 AGENTS.md 与 docs/conventions.md 为准；接口以 contracts/openapi.yaml 为准

`validated: metadata-only` 只表示来源元数据检查通过，不能证明回答内容正确，界面也不得这样表述。

## 界面约定

主题集中在 `src/theme.ts` 与全局 CSS 变量中，页面的专项布局使用各自的 CSS。主操作、数据和关键状态直接展示，指标定义、检索参数、错误编号等按需展开。表单标签保持可见；表格在自身容器内滚动；图表按实际容器宽度绘制，支持键盘读取精确值。问答生成时，停止操作位于输入区；向上阅读会暂停自动跟随，回到末尾后恢复。

完整审查和截图见 [界面设计审查与改造](../docs/ui-redesign.md)。

## 依赖基线

2026-10-14 通过官方 npm registry 核对：React/React DOM 19.3.0、Ant Design 6.6.6、Vite 8.3.4、@vitejs/plugin-react 6.1.2、Vitest 5.0.4、@types/react 与 @types/react-dom 19.3.0。TypeScript 固定经核对的 5.9.3 兼容基线，不追随新主版本。2026-10-15 新增仅测试用的 happy-dom 21.0.1 与 @testing-library/react 16.3.3（交互测试环境，不进入构建产物）。2026-11-19 将 Ant Design 已依赖的 dayjs 1.11.23 列为直接依赖，供日期选择器使用，替换原生日期输入。package.json 使用精确版本，package-lock.json 锁定依赖树。

查证：<https://registry.npmjs.org/react>、<https://registry.npmjs.org/antd>、<https://registry.npmjs.org/vite>、<https://registry.npmjs.org/typescript>。依赖版本核对不等同于安全审计；上线前另行审查依赖及生产鉴权。
