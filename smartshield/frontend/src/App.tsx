import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Boxes,
  ChevronRight,
  FlaskConical,
  Gauge,
  Layers3,
  ListFilter,
  Menu,
  Presentation,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { Dashboard } from "./components/Dashboard";
import { useResource } from "./lib/useResource";
import type { AccountPage, CaseIds } from "./types/api";

const Investigation = lazy(() =>
  import("./components/Investigation").then((module) => ({ default: module.Investigation })),
);
const Sandbox = lazy(() => import("./components/Sandbox").then((module) => ({ default: module.Sandbox })));
const Showcase = lazy(() => import("./components/Showcase").then((module) => ({ default: module.Showcase })));

type Page = "dashboard" | "investigation" | "sandbox" | "showcase";
interface Location {
  page: Page;
  id: string | null;
}

/** Restore the active workspace and optional account from the URL fragment. */
function current(): Location {
  const [route, id] = window.location.hash.slice(1).split("/");
  return {
    page: route === "investigation" || route === "sandbox" || route === "showcase" ? route : "dashboard",
    id: id || null,
  };
}

const sections = [
  { id: "showcase", name: "路演演示台", icon: Presentation },
  { id: "dashboard", name: "风控概览", icon: Gauge },
  { id: "investigation", name: "存量排查", icon: ListFilter },
  { id: "sandbox", name: "模拟沙盒", icon: FlaskConical },
] as const;

/** Provide keyboard navigation to verified cases, matching accounts and workspaces. */
function Palette({
  close,
  go,
  cases,
}: {
  close: () => void;
  go: (page: Page, id?: string | null) => void;
  cases: CaseIds | null;
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(0);
  const { data, error, busy } = useResource<AccountPage>(
    term.trim() ? "/accounts?page_size=6&q=" + encodeURIComponent(term.trim()) : null,
  );
  const searchKey = (value: string) => value.replace(/\s+/g, "").toLowerCase();
  const actions = [
    ...(cases
      ? [
          {
            label: "案例 A · 涉诈中转账户",
            key: cases.caseA,
            fn: () => go("investigation", cases.caseA),
          },
          {
            label: "案例 B · 正常高频小商户",
            key: cases.caseB,
            fn: () => go("investigation", cases.caseB),
          },
        ]
      : []),
    { label: "路演演示台", key: "全屏路演剧场", fn: () => go("showcase") },
    { label: "模拟沙盒", key: "攻防演练", fn: () => go("sandbox") },
    { label: "风控概览", key: "阈值 ROI", fn: () => go("dashboard") },
    { label: "存量排查", key: "排查队列", fn: () => go("investigation") },
  ].filter((item) => searchKey(item.label + " " + item.key).includes(searchKey(term)));
  const matching =
    data?.items.filter(
      (row) => term.trim() && row.accountId.toLowerCase().includes(term.trim().toLowerCase()),
    ) || [];
  const results = [
    ...actions,
    ...matching.map((row) => ({
      label: row.accountId,
      key: (row.riskScore * 100).toFixed(1) + " 分",
      fn: () => go("investigation", row.accountId),
    })),
  ];
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  function select(index: number) {
    if (results[index]) {
      results[index].fn();
      close();
    }
  }
  return (
    <dialog
      ref={dialog}
      className="command-modal"
      onCancel={close}
      aria-label="快捷指令"
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="command-body">
        <div className="command-input">
          <Search size={18} />
          <input
            autoFocus
            aria-label="搜索账户或案例"
            value={term}
            placeholder="搜索账户 ID、案例 A/B 或页面…"
            onChange={(e) => {
              setTerm(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) =>
                  Math.min(
                    Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)),
                    Math.max(0, results.length - 1),
                  ),
                );
              }
              if (e.key === "Enter") {
                e.preventDefault();
                select(active);
              }
            }}
          />
          <button className="icon-btn" onClick={close} aria-label="关闭快捷指令">
            <X size={17} />
          </button>
        </div>
        <div className="commands">
          <div className="eyebrow">{term ? "搜索结果" : "快捷入口"}</div>
          {results.map((a, i) => (
            <button
              className={i === active ? "selected" : ""}
              key={a.label + a.key}
              onMouseEnter={() => setActive(i)}
              onClick={() => select(i)}
            >
              <span>{a.label}</span>
              <code>{a.key}</code>
              <ArrowRight size={14} />
            </button>
          ))}
          {!results.length && <p className="muted">{busy ? "正在搜索…" : error || "没有匹配账户或页面"}</p>}
        </div>
      </div>
    </dialog>
  );
}

/** Render the institutional workbench shell and synchronize navigation with browser history. */
export default function App(): React.JSX.Element {
  const [route, setRoute] = useState(current);
  const [palette, setPalette] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const { data: health, error: healthError } = useResource<{ mockLlm: boolean }>("/health");
  const [caseAttempt, setCaseAttempt] = useState(0);
  const { data: cases, error: caseError } = useResource<CaseIds>("/cases", caseAttempt);
  const { data: highQueue } = useResource<AccountPage>("/accounts?split=VAL&risk_level=HIGH&page=1&page_size=4");

  const go = useCallback((page: Page, id?: string | null) => {
    setMobileNav(false);
    window.location.hash = page + (id ? "/" + encodeURIComponent(id) : "");
  }, []);

  useEffect(() => {
    const hash = () => {
      setRoute(current());
      window.scrollTo(0, 0);
    };
    const keys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
      if (e.key === "Escape") setMobileNav(false);
    };
    window.addEventListener("hashchange", hash);
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("keydown", keys);
    };
  }, []);

  const navigateAccount = (id: string | null) => go("investigation", id);
  const highCount = highQueue?.total;

  if (route.page === "showcase") {
    return (
      <div className="shell is-theater">
        <Suspense
          fallback={
            <p className="muted" role="status" style={{ padding: 32 }}>
              正在进入全屏路演剧场…
            </p>
          }
        >
          <Showcase
            onDeepDive={(page, id) => go(page, id)}
            onExit={() => go("dashboard")}
          />
        </Suspense>
        {palette && <Palette close={() => setPalette(false)} go={go} cases={cases} />}
      </div>
    );
  }

  return (
    <div className="shell">
      <a
        className="skip-link"
        href="#workspace"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("workspace")?.focus();
        }}
      >
        跳转到工作区
      </a>
      {mobileNav && (
        <button className="nav-backdrop" aria-label="关闭导航" onClick={() => setMobileNav(false)} />
      )}
      <aside className={`sidebar ${mobileNav ? "is-open" : ""}`}>
        <a className="brand" href="#dashboard" aria-label="智盾首页">
          <span className="brand-mark">
            <ShieldCheck size={22} strokeWidth={2.2} />
          </span>
          <span>
            <b>SmartShield</b>
            <small>智盾 · 银行级风控工作台</small>
          </span>
        </a>
        <div className="nav-caption">风控工作台</div>
        <nav aria-label="主导航">
          {sections.map(({ id, name, icon: Icon }) => (
            <a
              key={id}
              className={route.page === id ? "nav-item active" : "nav-item"}
              aria-current={route.page === id ? "page" : undefined}
              href={"#" + id}
              onClick={() => setMobileNav(false)}
            >
              <Icon size={17} />
              <span>{name}</span>
              {id === "investigation" && highCount != null && (
                <span className="nav-pill" aria-hidden="true">
                  {highCount}
                </span>
              )}
            </a>
          ))}
        </nav>

        {route.page === "investigation" && highQueue && highQueue.items.length > 0 && (
          <div className="side-queue" aria-label="高危快捷排查">
            <div className="side-queue-head">
              <span>快捷排查队列</span>
              <span className="mono">{highQueue.total} 户</span>
            </div>
            <div className="side-queue-list">
              {highQueue.items.slice(0, 4).map((item) => (
                <button
                  key={item.accountId}
                  type="button"
                  className={
                    "side-queue-item risk-" +
                    item.riskLevel +
                    (route.id === item.accountId ? " is-active" : "")
                  }
                  onClick={() => navigateAccount(item.accountId)}
                >
                  <code>
                    {item.accountId.slice(0, 4)}…{item.accountId.slice(-4)}
                  </code>
                  <span className="side-queue-score">{(item.riskScore * 100).toFixed(1)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="aside-bottom">
          <div className="model-tile">
            <Layers3 size={18} />
            <div>
              <b>LightGBM + TreeSHAP</b>
              <small>可解释风控归因引擎</small>
              <span className="model-tile-meta">验证集 AUC 0.936</span>
            </div>
          </div>
          <div className="sidebar-foot">
            <span className="dot" aria-hidden="true" />
            DCIC 2023 全量仿真数据
          </div>
        </div>
      </aside>

      <div className="shell-body">
        <header className="topbar">
          <button
            className="icon-btn mobile-menu"
            aria-label="打开导航"
            onClick={() => setMobileNav((x) => !x)}
          >
            <Menu size={20} />
          </button>
          <div className="breadcrumb">
            <Boxes size={15} /> 工作台 <ChevronRight size={13} />
            <strong>{sections.find((s) => s.id === route.page)?.name}</strong>
          </div>
          <div className="bar-actions">
            <button
              className="search-trigger"
              onClick={() => setPalette(true)}
              aria-label="搜索账户、案例和页面"
            >
              <Search size={14} />
              <span>搜索账户 ID、案例 A/B…</span>
              <kbd>Ctrl K</kbd>
            </button>
            <span className={"service-health" + (healthError ? " is-error" : "")}>
              <i className={health ? "live-pip" : "dot"} />
              {health ? (health.mockLlm ? "离线研判就绪" : "DeepSeek 研判就绪") : healthError ? "服务异常" : "连接中"}
            </span>
            <span className="analyst">
              <UserCheck size={14} />
              高级反洗钱分析师
            </span>
          </div>
        </header>

        <main id="workspace" tabIndex={-1} className="workspace">
          {caseError && (
            <div role="alert" className="error-banner">
              案例读取失败 · {caseError} <button onClick={() => setCaseAttempt((n) => n + 1)}>重试</button>
            </div>
          )}
          <Suspense
            fallback={
              <p className="muted" role="status">
                正在打开工作区…
              </p>
            }
          >
            {route.page === "dashboard" && <Dashboard cases={cases} onAccount={navigateAccount} />}
            {route.page === "investigation" && (
              <Investigation accountId={route.id} onSelect={navigateAccount} />
            )}
            {route.page === "sandbox" && <Sandbox initialId={route.id} />}
          </Suspense>
        </main>
      </div>
      {palette && <Palette close={() => setPalette(false)} go={go} cases={cases} />}
    </div>
  );
}
