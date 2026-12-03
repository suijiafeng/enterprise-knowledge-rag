import { App as AntApp, Breadcrumb, Button, ConfigProvider, Drawer, Layout, Menu, Spin } from "antd";
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ConnectControl, SessionProvider, useSession } from "./session";
import { demoLoginAllowed, LoginPage } from "./features/login/LoginPage";
import { NAV, NEEDS_KB, visibleNav, type NavKey } from "./nav";
import { LAZY_ROUTES } from "./routes";
import { NoKnowledgeBase } from "./NoKnowledgeBase";
import { appTheme } from "./theme";
import { NavIcon } from "./components/NavIcon";

export type { NavKey, PageContext } from "./nav";

const ROLE_LABEL: Record<string, string> = { IT_ADMIN: "IT 管理员", KB_OPERATOR: "知识库运营", EMPLOYEE: "员工" };

type Mode = "login" | "sample";

export function App({ initialMode = "login" }: { initialMode?: Mode }) {
  return (
    <ConfigProvider button={{ autoInsertSpace: false }} theme={appTheme}>
      <SessionProvider>
        <Entry initialMode={initialMode} />
      </SessionProvider>
    </ConfigProvider>
  );
}

/** 登录页的提示贴近顶部；控制台根据实际顶栏高度定位，72px 仅作为初始值。 */
export const TOAST_TOP = { console: 72, login: 12 } as const;

/** 先登录；会话连接后或用户选择示例数据时才显示控制台。 */
function Entry({ initialMode }: { initialMode: Mode }) {
  const session = useSession();
  const [mode, setMode] = useState<Mode>(initialMode);
  const onLoginPage = !session.client && mode === "login";
  const [shellHeader, setShellHeader] = useState<HTMLElement | null>(null);
  const [consoleToastTop, setConsoleToastTop] = useState<number>(TOAST_TOP.console);
  useLayoutEffect(() => {
    if (!shellHeader) return;
    const update = () => setConsoleToastTop(Math.ceil(shellHeader.getBoundingClientRect().bottom) + 8);
    update();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    observer?.observe(shellHeader);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [shellHeader]);
  let view: ReactNode;
  if (onLoginPage && session.restoring) view = <div className="route-loading login-restoring"><Spin /></div>;
  else if (onLoginPage) {
    view = (
      <LoginPage onLogin={session.login} demo={demoLoginAllowed() ? session.status?.demoLogin : null} onBrowseSamples={() => setMode("sample")}
        sessionLost={session.sessionLost} onSessionLostShown={session.acknowledgeSessionLost} />
    );
  } else view = <Shell onLogin={() => setMode("login")} headerRef={setShellHeader} />;
  // 同一个 App 包住登录页和控制台：登录成功的欢迎提示在切到控制台后继续显示（随之下移到顶栏下方）。
  return <AntApp message={{ top: onLoginPage ? TOAST_TOP.login : consoleToastTop, maxCount: 3, duration: 3 }}>{view}</AntApp>;
}

/** 环境信息按需展开，业务页面保留具体问题与来源状态。 */
export function DevBanner({ connected }: { connected: boolean }) {
  return (
    <details className="environment-note" role="note">
      <summary>{connected ? "本地环境" : "示例数据"}</summary>
      <div className="environment-details">
        <strong>尚未接入生产服务</strong>
        <p>{connected ? "当前连接本地数据" : "当前展示虚构示例，登录后使用已授权的知识库"}</p>
        <p>系统核对引用的来源信息，请结合原文判断回答是否准确</p>
      </div>
    </details>
  );
}

/** 管理端外壳：侧栏通高，内容区单独滚动；页面按路由懒加载。 */
function Shell({ onLogin, headerRef }: { onLogin: () => void; headerRef: (element: HTMLElement | null) => void }) {
  const session = useSession();
  const [chosen, setActive] = useState<NavKey>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const content = useRef<HTMLElement>(null);
  const mobileTrigger = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const wasNavOpen = useRef(false);
  useLayoutEffect(() => {
    const restore = wasNavOpen.current && !mobileNavOpen;
    wasNavOpen.current = mobileNavOpen;
    if (restore) mobileTrigger.current?.focus({ preventScroll: true });
  }, [mobileNavOpen]);
  useEffect(() => {
    const layout = window.matchMedia("(min-width: 992px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileNavOpen(false);
    };
    layout.addEventListener("change", closeOnDesktop);
    return () => layout.removeEventListener("change", closeOnDesktop);
  }, []);
  const nav = visibleNav(session.client ? session.account?.roles ?? [] : undefined);
  // 换了账号或角色被降低后，当前页面不在菜单里时回到总览。
  const active: NavKey = nav.some((n) => n.key === chosen) ? chosen : "overview";
  const kbName = session.knowledgeBases.find((k) => k.id === session.kbId)?.name;
  const current = NAV.find((n) => n.key === active) ?? NAV[0];
  const Page = LAZY_ROUTES[active];
  const blocked = session.client && !session.kbId && NEEDS_KB.includes(active);
  const menuItems = nav.map(({ key, label }) => ({ key, label, icon: <NavIcon name={key} />, className: key === "debug" || key === "integration" ? "nav-section-start" : "" }));
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [active]);

  return (
    <Layout className="shell">
      <Layout.Sider theme="dark" width={240} className="shell-sider">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">知</span>
          <div>
            <div className="brand-name">知库 RAG</div>
            <div className="brand-sub">企业知识库</div>
          </div>
        </div>
        <Menu
          theme="dark"
          mode="inline"
          className="shell-menu"
          selectedKeys={[active]}
          onClick={({ key }) => setActive(key as NavKey)}
          items={menuItems}
        />
        {session.account && <div className="shell-user">
          <div>
            <div className="brand-name" title={session.account.displayName ?? session.account.username}>{session.account.displayName ?? session.account.username}</div>
            <div className="brand-sub">{session.account.username} · {session.account.roles.map((r) => ROLE_LABEL[r] ?? r).join(" / ")}</div>
          </div>
        </div>}
      </Layout.Sider>
      <Layout className="shell-main">
        <Layout.Header ref={headerRef} className="shell-header">
          <div className="shell-header-start">
            <Button ref={mobileTrigger} className="shell-mobile-trigger" aria-label="打开导航" aria-haspopup="dialog"
              aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)}>
              菜单
            </Button>
            <Breadcrumb items={[{ title: <span className="breadcrumb-kb" title={kbName ?? "知识库"}>{kbName ?? "知识库"}</span> }, { title: current.label }]} />
          </div>
          <div className="shell-tools">
            <DevBanner connected={Boolean(session.client)} />
            <ConnectControl onLogin={onLogin} />
          </div>
        </Layout.Header>
        <Layout.Content ref={content} className={active === "qa" ? "shell-content shell-content-qa" : "shell-content"}>
          {blocked ? <NoKnowledgeBase /> : (
            <Suspense fallback={<div className="route-loading"><Spin /></div>}>
              <Page client={session.client} kbId={session.kbId} kbName={kbName} status={session.status} statusError={session.statusError} navigate={setActive} />
            </Suspense>
          )}
        </Layout.Content>
      </Layout>
      {mobileNavOpen && (
        <Drawer title="功能导航" placement="left" size={288} open focusable={{ focusTriggerAfterClose: false }}
          onClose={() => setMobileNavOpen(false)} styles={{ body: { padding: "8px 12px" } }}>
          <Menu mode="inline" className="shell-mobile-menu" selectedKeys={[active]} items={menuItems}
            onClick={({ key }) => { setActive(key as NavKey); setMobileNavOpen(false); }} />
        </Drawer>
      )}
    </Layout>
  );
}
