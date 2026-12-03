import { Alert, Button, Card, Input, Modal, Popconfirm, Select, Tabs, Typography } from "antd";
import { AccountsPanel } from "./AccountsPanel";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type AdminKnowledgeBase, type ApiClient, type DirectoryUser, type Grant, type KbAction, type Me, type Role, type RolePolicy, type Rule } from "../../api/client";
import { useNotice } from "../../notice";
import { EmptyState, LoadingList } from "../../components/StateViews";
import "./authorization.css";

const ROLE_LABEL: Record<Role, string> = { IT_ADMIN: "IT 管理员", KB_OPERATOR: "知识库运营", EMPLOYEE: "普通员工" };
const ACTION_LABEL: Record<KbAction, string> = {
  ASK_AND_CITE: "问答、引用与原文",
  MANAGE_DOCUMENTS: "文档上传 / 发布 / 撤回",
  DEBUG_AND_EVALUATE: "检索调试与评测",
  READ_OTHERS_CONVERSATIONS: "查看他人问答正文",
};
const RULE_LABEL: Record<Rule, string> = { ALLOWED: "✓", REQUIRES_EXPLICIT_GRANT: "需显式授权", NEVER: "—" };

export const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());

const failure = (e: unknown) => (e instanceof ApiError ? `${e.message}（${e.code}${e.requestId ? ` · ${e.requestId}` : ""}）` : "请求失败");

/** 由 GET /api/policy/roles 渲染，因此页面永远不会与服务端的 RolePolicy 脱节。 */
export function RoleMatrix({ policy }: { policy: RolePolicy }) {
  return (
    <table className="role-matrix">
      <thead>
        <tr>
          <th>操作（还需知识库授权）</th>
          {policy.roles.map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}
        </tr>
      </thead>
      <tbody>
        {policy.actions.map((a) => (
          <tr key={a}>
            <td>{ACTION_LABEL[a]}</td>
            {policy.roles.map((r) => {
              const rule = policy.rules[r][a];
              return <td key={r} className={`rule-${rule.toLowerCase()}`}>{RULE_LABEL[rule]}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AuthorizationRules({ policy }: { policy: RolePolicy | undefined }) {
  return (
    <details className="authorization-policy">
      <summary>角色权限与授权规则</summary>
      {policy && <div className="authorization-policy-scroll" tabIndex={0} aria-label="角色权限矩阵"><RoleMatrix policy={policy} /></div>}
      <ul className="proposal-list">
        <li>角色与知识库授权需同时满足；标为「需显式授权」的操作目前不开放</li>
        <li>撤权从下一次请求生效，相关历史回答按来源权限隐藏</li>
      </ul>
    </details>
  );
}

/** 选项文本：姓名 · 部门 · 邮箱。 */
export const userLabel = (u: Pick<DirectoryUser, "displayName" | "department" | "email">) =>
  [u.displayName, u.department, u.email].filter(Boolean).join(" · ");

/** 按姓名 / 邮箱 / 部门搜索目录用户；输入完整用户 ID 且目录里没有时，仍可按 ID 授权。 */
export function UserPicker({ client, granted, value, onChange, id, disabled }: {
  client: ApiClient;
  granted: Set<string>;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  id?: string;
  disabled?: boolean;
}) {
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const seq = useRef(0);

  const search = useCallback(async (q: string) => {
    const mine = ++seq.current;
    setLoading(true);
    setSearchError(false);
    try {
      const found = await client.users(q.trim());
      if (mine === seq.current) setUsers(found);
    } catch {
      if (mine === seq.current) { setUsers([]); setSearchError(true); }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    const timer = setTimeout(() => void search(query), query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [query, search]);

  const options = users.map((u) => ({
    value: u.id,
    disabled: granted.has(u.id),
    label: (
      <div className="user-option">
        <span>{u.displayName}{granted.has(u.id) && <span className="card-unit"> · 已授权</span>}</span>
        <span className="card-unit">{[u.department, u.email].filter(Boolean).join(" · ")}</span>
      </div>
    ),
    title: userLabel(u),
  }));
  const raw = query.trim();
  if (isUuid(raw) && !users.some((u) => u.id === raw.toLowerCase())) {
    options.push({ value: raw.toLowerCase(), disabled: granted.has(raw.toLowerCase()), title: raw,
      label: <div className="user-option"><span>按 ID 授权</span><span className="card-unit mono">{raw}</span></div> });
  }

  return (
    <div className="authorization-picker">
      <Select
      {...(id ? { id } : {})}
      className="user-picker"
      showSearch={{ filterOption: false, onSearch: setQuery }}
      allowClear
      disabled={!!disabled}
      loading={loading}
      value={value}
      placeholder="搜索姓名、邮箱或部门"
      notFoundContent={loading ? "搜索中…" : searchError ? "用户搜索失败" : "没有匹配的用户"}
      options={options}
      optionLabelProp="title"
      onChange={(v?: string) => onChange(v)}
      aria-label="选择用户"
      />
      {searchError && <div className="authorization-search-error" role="alert">用户搜索失败<Button type="link" size="small" onClick={() => void search(query)}>重试搜索</Button></div>}
    </div>
  );
}

function Members({ client, kb, onChanged }: { client: ApiClient; kb: AdminKnowledgeBase; onChanged: () => void }) {
  const [grants, setGrants] = useState<Grant[]>();
  const [userId, setUserId] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const [pending, setPending] = useState<string>();
  const notice = useNotice();

  const load = useCallback(async () => {
    try {
      setGrants(await client.grants(kb.id));
      setLoadError(undefined);
    } catch (e) {
      setLoadError(failure(e));
    }
  }, [client, kb.id]);
  useEffect(() => void load(), [load]);

  const act = async (key: string, fn: () => Promise<unknown>, done: string) => {
    if (pending) return;
    setPending(key);
    try {
      await fn();
      setUserId(undefined);
      notice.success(done);
    } catch (e) {
      notice.error(failure(e), 5);
    }
    await load();
    onChanged();
    setPending(undefined);
  };

  const granted = new Set((grants ?? []).map((g) => g.userId));
  return (
    <Card size="small" className="authorization-members" title={<span className="authorization-current-name">{kb.name}</span>}>
      {loadError && <Alert type="error" showIcon className="scaffold-alert" title={`成员列表读取失败：${loadError}`} action={<Button size="small" onClick={() => void load()}>重试</Button>} />}
      <label className="authorization-field-label" htmlFor={`grant-user-${kb.id}`}>选择用户</label>
      <div className="grant-bar">
        <UserPicker id={`grant-user-${kb.id}`} client={client} granted={granted} value={userId} onChange={setUserId} disabled={!!pending} />
        <Button type="primary" loading={pending === "grant"} disabled={!userId || !!pending || grants === undefined || !!loadError} onClick={() => userId && act("grant", () => client.grant(kb.id, userId), "已授权，下一次请求立即生效")}>授权访问</Button>
      </div>
      <p className="authorization-picker-hint">也可粘贴完整的用户 ID</p>
      <div className="authorization-members-heading">已授权成员{grants && <span>{grants.length} 人</span>}</div>
      {grants === undefined && !loadError && <LoadingList />}
      {grants?.length === 0 && <EmptyState icon="doc" title="暂无授权成员" description="选择用户后授予访问权限" />}
      {!!grants?.length && <>
        <div className="authorization-member-columns" aria-hidden="true"><span>成员</span><span>授权时间</span><span>操作</span></div>
        <ul className="authorization-member-list" aria-label="已授权成员">
          {grants.map((g) => <li key={g.userId} className="authorization-member">
            {g.displayName ? (
              <div className="user-cell">
                <span>{g.displayName}</span>
                <span className="card-unit">{[g.department, g.email].filter(Boolean).join(" · ")}</span>
              </div>
            ) : (
              <div className="user-cell">
                <span className="card-unit">未同步到目录</span>
                <span className="mono card-unit">{g.userId}</span>
              </div>
            )}
            <time className="authorization-granted-at" dateTime={g.grantedAt}><span>授权于 </span>{new Date(g.grantedAt).toLocaleString("zh-CN")}</time>
              <Popconfirm
                title={`撤销「${g.displayName ?? g.userId}」对「${kb.name}」的访问？`}
                description="下一次请求立即生效；该用户基于此库的历史回答将被隐藏。"
                okText="撤销"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                classNames={{ root: "authorization-confirm" }}
                onConfirm={() => act(g.userId, () => client.revoke(kb.id, g.userId), "已撤销")}
              >
                <Button size="small" danger disabled={!!pending} loading={pending === g.userId} aria-label={`撤销 ${g.displayName ?? g.userId} 的访问`}>撤销</Button>
              </Popconfirm>
          </li>)}
        </ul>
      </>}
    </Card>
  );
}

/** 面向 IT 管理员的知识库授权，以及实时角色矩阵。 */
export function UsersPage({ client }: { client: ApiClient | undefined }) {
  const [me, setMe] = useState<Me>();
  const [policy, setPolicy] = useState<RolePolicy>();
  const [kbs, setKbs] = useState<AdminKnowledgeBase[]>();
  const [selected, setSelected] = useState<string>();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [error, setError] = useState<string>();
  const notice = useNotice();
  const admin = me?.roles.includes("IT_ADMIN") ?? false;

  const loadKbs = useCallback(async () => {
    if (!client) return;
    try {
      const list = await client.adminKnowledgeBases();
      setKbs(list);
      setSelected((s) => s ?? list[0]?.id);
    } catch (e) {
      setError(failure(e));
    }
  }, [client]);

  useEffect(() => {
    if (!client) return;
    Promise.all([client.me(), client.rolePolicy()]).then(([m, p]) => {
      setMe(m);
      setPolicy(p);
      if (m.roles.includes("IT_ADMIN")) void loadKbs();
    }, (e: unknown) => setError(failure(e)));
  }, [client, loadKbs]);

  const create = async () => {
    if (!client || !name.trim() || createPending) return;
    setCreatePending(true);
    setCreateError(undefined);
    try {
      const created = await client.createKnowledgeBase(name.trim());
      setName("");
      setSelected(created.id);
      setCreating(false);
      notice.success(`已新建知识库「${created.name}」，记得给成员授权`);
    } catch (e) {
      setCreateError(failure(e));
    }
    await loadKbs();
    setCreatePending(false);
  };

  const current = kbs?.find((k) => k.id === selected);
  const grants = (
    <div className="authorization-panel">
      <div className="authorization-workspace">
        <Card size="small" className="authorization-libraries" title={<>知识库 <span className="card-unit">{kbs?.length ?? 0}</span></>} extra={<Button size="small" aria-label="新建知识库" onClick={() => { setCreateError(undefined); setCreating(true); }}>新建</Button>}>
          {kbs === undefined && !error && <LoadingList />}
          {kbs?.length === 0 && <EmptyState icon="doc" title="暂无知识库" description="点击新建开始添加" />}
          {!!kbs?.length && <div className="authorization-library-mobile">
            <Select id="authorization-kb" aria-label="选择授权知识库" value={selected} onChange={setSelected} options={kbs.map((k) => ({ value: k.id, label: k.name }))} />
            {current && <span className="authorization-library-meta">{current.memberCount} 名成员 · 创建于 {new Date(current.createdAt).toLocaleDateString("zh-CN")}</span>}
          </div>}
          <ul className="authorization-library-list" aria-label="选择知识库">
            {kbs?.map((k) => <li key={k.id}>
              <button type="button" className="authorization-library" aria-label={`选择知识库 ${k.name}`} aria-pressed={k.id === selected} onClick={() => setSelected(k.id)}>
                <span className="authorization-library-name">{k.name}</span>
                <span className="authorization-library-meta"><span>{k.memberCount} 名成员</span><span>创建于 {new Date(k.createdAt).toLocaleDateString("zh-CN")}</span></span>
              </button>
            </li>)}
          </ul>
        </Card>
        {client && current ? <Members key={current.id} client={client} kb={current} onChanged={() => void loadKbs()} /> : <div className="authorization-no-library"><EmptyState icon="doc" title={kbs?.length ? "请选择知识库" : "新建知识库后添加成员"} description="" /></div>}
      </div>
      <AuthorizationRules policy={policy} />
      <Modal title="新建知识库" open={creating} width={440} okText="创建知识库" cancelText="取消" confirmLoading={createPending} okButtonProps={{ disabled: !name.trim() || createPending }} cancelButtonProps={{ disabled: createPending }} closable={!createPending} mask={{ closable: !createPending }} keyboard={!createPending} onOk={() => void create()} onCancel={() => { setCreating(false); setName(""); }}>
        {createError && <Alert type="error" showIcon title={createError} className="scaffold-alert" />}
        <label className="authorization-field-label" htmlFor="new-kb-name">知识库名称</label>
        <Input id="new-kb-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} disabled={createPending} onPressEnter={() => void create()} />
      </Modal>
    </div>
  );

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Typography.Title level={3} className="page-title">用户与权限</Typography.Title>
        </div>
      </div>
      {!client && <EmptyState icon="doc" title="登录后管理用户与权限" description="需要 IT 管理员账号" />}
      {error && <Alert type="error" showIcon className="scaffold-alert" title={`读取失败：${error}`} />}
      {client && !me && !error && <LoadingList />}
      {client && me && !admin && <Alert type="warning" showIcon className="scaffold-alert" title="需要 IT 管理员角色才能管理授权" />}
      {admin && client ? (
        <Tabs className="users-tabs" defaultActiveKey="accounts" items={[
          { key: "accounts", label: "账号", children: <AccountsPanel client={client} selfId={me?.userId} /> },
          { key: "grants", label: "知识库授权", children: grants },
        ]} />
      ) : null}
    </div>
  );
}
