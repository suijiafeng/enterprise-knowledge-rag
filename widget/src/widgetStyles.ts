/** 所有选择器均以 .zhiku- 为前缀，避免样式泄漏到宿主页面。 */
export const WIDGET_CSS = `
.zhiku-root{position:fixed;right:24px;bottom:24px;z-index:2147483000;font:14px/1.7 ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif;color:#20252c;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.zhiku-root,.zhiku-root *{box-sizing:border-box}
.zhiku-root button{font-family:inherit;transition:background-color 150ms ease-out,border-color 150ms ease-out,color 150ms ease-out}
.zhiku-root button:focus-visible,.zhiku-root textarea:focus-visible{outline:2px solid var(--zhiku-primary);outline-offset:3px}
.zhiku-launcher{width:48px;height:48px;border-radius:12px;border:1px solid var(--zhiku-primary);background:var(--zhiku-primary);color:#fff;display:grid;place-items:center;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.08)}
.zhiku-launcher:hover{filter:brightness(.94)}
.zhiku-panel{position:relative;width:400px;height:640px;max-width:calc(100vw - 48px);max-height:calc(100vh - 48px);max-height:calc(100dvh - 48px);background:#fff;border:1px solid #e2e5e9;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.08);display:flex;flex-direction:column;overflow:hidden}
.zhiku-header{display:flex;align-items:center;gap:12px;padding:16px;background:#fff;color:#20252c;border-bottom:1px solid #e2e5e9}
.zhiku-header>div{min-width:0}
.zhiku-header h2{margin:0;font-size:16px;font-weight:500;line-height:1.5;overflow-wrap:anywhere}
.zhiku-header p{margin:4px 0 0;font-size:12px;color:#667085;overflow-wrap:anywhere}
.zhiku-logo{width:32px;height:32px;flex:none;border-radius:8px;background:var(--zhiku-primary);color:#fff;display:grid;place-items:center;font-weight:500;font-size:16px}
.zhiku-close{margin-left:auto;border:0;flex:none;background:transparent;color:#596579;font-size:24px;line-height:1;cursor:pointer;border-radius:8px;width:32px;height:32px}
.zhiku-close:hover{background:#f5f6f8}
.zhiku-body{flex:1;min-height:0;overflow-y:auto;padding:20px;display:flex;flex-direction:column;gap:20px;background:#fff;overscroll-behavior:contain}
.zhiku-intro{margin:24px 0 0;font-size:20px;font-weight:500;line-height:1.5}
.zhiku-bot{width:100%;padding:0 0 20px;border-bottom:1px solid #e2e5e9;white-space:pre-wrap;overflow-wrap:anywhere}
.zhiku-user{align-self:flex-end;max-width:90%;background:#eef2fb;border-radius:8px;padding:8px 12px;white-space:pre-wrap;overflow-wrap:anywhere}
.zhiku-quick{display:grid;gap:8px}
.zhiku-chip{border:1px solid #e2e5e9;border-radius:8px;background:#fff;color:#596579;padding:8px 12px;font:inherit;text-align:left;cursor:pointer;overflow-wrap:anywhere}
.zhiku-chip:hover{background:#f5f6f8;border-color:var(--zhiku-primary);color:var(--zhiku-primary)}
.zhiku-cite{border:0;background:none;color:var(--zhiku-primary);padding:0 2px;font:inherit;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.zhiku-source{margin-top:12px;background:#f5f6f8;border-left:2px solid var(--zhiku-primary);border-radius:0 8px 8px 0;padding:12px;font-size:13px;color:#596579}
.zhiku-source strong{display:block;color:#20252c;font-weight:500}
.zhiku-source-index{color:var(--zhiku-primary);font-variant-numeric:tabular-nums}
.zhiku-source p{margin:8px 0 0}
.zhiku-note{margin:12px 0 0;font-size:12px;color:#667085}
.zhiku-error{color:#b42318}
.zhiku-toast{position:absolute;top:72px;left:50%;transform:translateX(-50%);z-index:3;max-width:calc(100% - 32px);padding:8px 12px;border-radius:8px;background:#fff;border:1px solid #e2e5e9;box-shadow:0 4px 12px rgba(0,0,0,.08);font-size:13px;color:#20252c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zhiku-toast-ok::before{content:"✓ ";color:#168348}
.zhiku-toast-error::before{content:"! ";color:#b42318;font-weight:600}
.zhiku-feedback{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px;font-size:12px;color:#667085}
.zhiku-feedback button{border:1px solid #e2e5e9;background:#fff;border-radius:8px;padding:4px 8px;min-height:32px;font:inherit;font-size:12px;color:#596579;cursor:pointer}
.zhiku-feedback button:hover{background:#f5f6f8}
.zhiku-feedback button[aria-pressed="true"]{border-color:var(--zhiku-primary);color:var(--zhiku-primary)}
.zhiku-form{display:flex;align-items:stretch;gap:12px;padding:16px;border-top:1px solid #e2e5e9;background:#fff}
.zhiku-form textarea{flex:1;resize:none;border:1px solid #e2e5e9;border-radius:8px;padding:8px 12px;font:inherit;line-height:22px;height:64px;color:#20252c;background:#fff;min-width:0}
.zhiku-form textarea::placeholder{color:#667085}
.zhiku-send,.zhiku-stop{flex:0 0 88px;height:64px;border:1px solid transparent;border-radius:8px;background:var(--zhiku-primary);color:#fff;padding:8px 12px;font:inherit;line-height:22px;white-space:nowrap;cursor:pointer}
.zhiku-send:disabled{background:#edf0f4;color:#667085;border-color:#e2e5e9;cursor:not-allowed}
.zhiku-stop{background:#1e2635;white-space:nowrap}
@media (max-width:480px){.zhiku-root{right:0;bottom:0}.zhiku-panel{width:100vw;max-width:100vw;height:100vh;height:100dvh;max-height:100vh;max-height:100dvh;border:0;border-radius:0;box-shadow:none}.zhiku-header{padding-top:max(16px,env(safe-area-inset-top))}.zhiku-close{width:44px;height:44px}.zhiku-body{padding:16px}.zhiku-form{padding-bottom:max(16px,env(safe-area-inset-bottom))}.zhiku-root .zhiku-launcher{margin:0 16px max(16px,env(safe-area-inset-bottom)) 0}}
@media (prefers-reduced-motion:reduce){.zhiku-root button{transition:none}}
`;
