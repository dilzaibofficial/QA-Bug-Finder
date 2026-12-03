import { Link, useNavigate } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Sidebar from "./Sidebar";
import {
  FaUpload, FaBug, FaExclamationTriangle, FaCheckCircle, FaArrowRight, FaChevronDown,
  FaFileCode, FaFileArchive, FaFileAlt, FaMagic, FaRobot, FaClipboardList, FaUserFriends,
  FaSyncAlt, FaUserTie, FaInbox, FaCrown, FaBolt,
} from "react-icons/fa";
import { getDashboardStats, getAllBugs, getHistory, aiFixStatus, getActiveTeamId } from "../api";
import { onBugsChanged } from "../socket";
// dashboard.css still carries global rules other pages (History, Login) rely on — keep it.
import "./dashboard.css";
import "./dashx.css";

const STEPS = [
  { icon: <FaUpload />, tone: "s1", title: "File Upload", body: "Upload a .log, .zip or code file to the platform." },
  { icon: <FaFileAlt />, tone: "s2", title: "Reading & Analysis", body: "Your code and logs are read and analyzed in depth." },
  { icon: <FaRobot />, tone: "s3", title: "AI Bug Detection", body: "AI scans every file and detects bugs automatically." },
  { icon: <FaClipboardList />, tone: "s4", title: "Bug Details", body: "Bug type, line number, reason and a suggested fix." },
  { icon: <FaUserFriends />, tone: "s5", title: "Responsibility", body: "AI tells who should fix it: QA, Developer, Analyst…" },
  { icon: <FaSyncAlt />, tone: "s6", title: "Re-testing", body: "Fix the bugs, re-run the analysis and verify the result." },
  { icon: <FaCheckCircle />, tone: "s7", title: "Final Status", body: "Bugs are marked Fixed, Pending or Reopened." },
];

const SEVERITIES = [
  { key: "Critical", tone: "sev-critical" },
  { key: "High", tone: "sev-high" },
  { key: "Medium", tone: "sev-medium" },
  { key: "Low", tone: "sev-low" },
];
const SEV_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const UNRESOLVED = new Set(["Open", "In Progress", "Reopened"]);

/* ───────────────────────── helpers ───────────────────────── */

// Timestamps from the API are naive UTC (no "Z") — read them as UTC so "5m ago" is right everywhere.
const parseUtc = (s) => {
  if (!s) return null;
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

function timeAgo(s) {
  const d = parseUtc(s);
  if (!d) return "";
  const sec = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (sec < 45) return "just now";
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function fmtSize(bytes) {
  if (!bytes) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
}

const baseName = (p = "") => String(p).split(/[\\/]/).pop();

function fileIcon(type = "") {
  const t = type.toUpperCase();
  if (t === "ZIP") return <FaFileArchive />;
  if (t === "LOG" || t === "TXT") return <FaFileAlt />;
  return <FaFileCode />;
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

// Animated number (skips the animation for reduced-motion users).
function Num({ value }) {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);
  useEffect(() => {
    const target = Number(value) || 0;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || shownRef.current === target) {
      shownRef.current = target;
      setShown(target);
      return undefined;
    }
    const from = shownRef.current;
    const t0 = performance.now();
    let raf;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / 700);
      const eased = 1 - Math.pow(1 - p, 3);
      shownRef.current = Math.round(from + (target - from) * eased);
      setShown(shownRef.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown.toLocaleString()}</>;
}

function Donut({ segments, total, label }) {
  const R = 15.9155; // circumference = 100, so dash lengths are plain percentages
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 1.2 : 0;
  let acc = 0;
  return (
    <svg viewBox="0 0 42 42" className="dx-donut" role="img" aria-label={label}>
      <circle className="dx-donut-track" cx="21" cy="21" r={R} fill="none" strokeWidth="5" />
      {total > 0 &&
        segments
          .filter((s) => s.value > 0)
          .map((s) => {
            const pct = (s.value / total) * 100;
            const el = (
              <circle
                key={s.key}
                className={`dx-seg ${s.tone}`}
                cx="21" cy="21" r={R} fill="none" strokeWidth="5"
                strokeDasharray={`${Math.max(pct - gap, 0.01)} ${100 - Math.max(pct - gap, 0.01)}`}
                strokeDashoffset={25 - acc}
              />
            );
            acc += pct;
            return el;
          })}
    </svg>
  );
}

function BarRow({ label, value, max, tone }) {
  return (
    <li className="dx-bar-row">
      <span className="dx-bar-label" title={label}>{label}</span>
      <span className="dx-bar-track" aria-hidden="true">
        <span className={`dx-bar-fill ${tone}`} style={{ width: `${max && value ? Math.max(4, (value / max) * 100) : 0}%` }} />
      </span>
      <span className="dx-bar-val">{value}</span>
    </li>
  );
}

function EmptyState({ icon, title, text, action }) {
  return (
    <div className="dx-empty">
      <span className="dx-empty-icon" aria-hidden="true">{icon}</span>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}

function Skel({ w = "100%", h = 14, style }) {
  return <span className="dx-skel" style={{ width: w, height: h, ...style }} aria-hidden="true" />;
}

/* ───────────────────────── page ───────────────────────── */

function Dashboard() {
  const navigate = useNavigate();
  const [showSteps, setShowSteps] = useState(() => localStorage.getItem("dx_steps_hidden") !== "1");
  const [stats, setStats] = useState({
    total_uploads: 0,
    total_bugs: 0,
    critical_bugs: 0,
    bug_status: { fixed: 0, in_progress: 0, pending: 0 },
    progress: { uploads: 0, bugs: 0, critical: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [bugs, setBugs] = useState(null);       // every bug in scope (null until loaded)
  const [history, setHistory] = useState(null); // recent uploads (null until loaded)
  const [ai, setAi] = useState(null);           // AI Bug Fixer status (Bug Plus + daily usage)

  const userId = localStorage.getItem("user_id") || "demo_user";
  const firstName = (localStorage.getItem("user_name") || "").trim().split(/\s+/)[0];
  const inProject = Boolean(getActiveTeamId());

  const pullStats = useCallback(() => {
    return getDashboardStats(userId)
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setStats(data);
        setOffline(false);
        setUpdatedAt(new Date());
      })
      .catch(() => setOffline(true))
      .finally(() => setLoading(false));
  }, [userId]);

  const pullDetail = useCallback(() => {
    getAllBugs(userId).then((d) => { if (!d.error) setBugs(d.bugs || []); }).catch(() => {});
    getHistory(userId).then((d) => { if (!d.error) setHistory(d.history || []); }).catch(() => {});
  }, [userId]);

  useEffect(() => {
    pullStats();
    pullDetail();
    aiFixStatus(userId).then((d) => setAi(d && !d.error ? d : null)).catch(() => {});

    // real-time: fast poll for the headline numbers, slower for the heavier lists, instant on socket events
    const fast = setInterval(() => { if (!document.hidden) pullStats(); }, 6000);
    const slow = setInterval(() => { if (!document.hidden) pullDetail(); }, 30000);
    const onVisible = () => { if (!document.hidden) { pullStats(); pullDetail(); } };
    document.addEventListener("visibilitychange", onVisible);
    const off = onBugsChanged(() => { pullStats(); pullDetail(); });
    return () => {
      clearInterval(fast);
      clearInterval(slow);
      document.removeEventListener("visibilitychange", onVisible);
      off();
    };
  }, [userId, pullStats, pullDetail]);

  const toggleSteps = () => {
    setShowSteps((v) => {
      localStorage.setItem("dx_steps_hidden", v ? "1" : "0");
      return !v;
    });
  };

  const { total_uploads, total_bugs, critical_bugs, bug_status, progress } = stats;

  // lifecycle: exact from the bug list once loaded, otherwise derived from the stats call
  const lifecycle = useMemo(() => {
    if (bugs) {
      const c = { open: 0, progress: 0, fixed: 0, closed: 0 };
      bugs.forEach((b) => {
        const s = b.status || "Open";
        if (s === "Fixed") c.fixed += 1;
        else if (s === "Close") c.closed += 1;
        else if (s === "In Progress") c.progress += 1;
        else c.open += 1; // Open + Reopened
      });
      return c;
    }
    const rest = Math.max(0, total_bugs - bug_status.fixed - bug_status.in_progress - bug_status.pending);
    return { open: bug_status.pending, progress: bug_status.in_progress, fixed: bug_status.fixed, closed: rest };
  }, [bugs, total_bugs, bug_status]);

  const lifeTotal = lifecycle.open + lifecycle.progress + lifecycle.fixed + lifecycle.closed;
  const resolved = lifecycle.fixed + lifecycle.closed;
  const resolvedPct = lifeTotal ? Math.round((resolved / lifeTotal) * 100) : 0;

  const segments = [
    { key: "open", label: "Open", value: lifecycle.open, tone: "st-open" },
    { key: "progress", label: "In progress", value: lifecycle.progress, tone: "st-progress" },
    { key: "fixed", label: "Fixed", value: lifecycle.fixed, tone: "st-fixed" },
    { key: "closed", label: "Closed", value: lifecycle.closed, tone: "st-closed" },
  ];

  // what still needs work: unresolved bugs only
  const openBugs = useMemo(() => (bugs ? bugs.filter((b) => UNRESOLVED.has(b.status || "Open")) : null), [bugs]);

  const bySeverity = useMemo(() => {
    if (!openBugs) return null;
    const m = {};
    openBugs.forEach((b) => { m[b.severity || "Medium"] = (m[b.severity || "Medium"] || 0) + 1; });
    return m;
  }, [openBugs]);

  const byType = useMemo(() => {
    if (!openBugs) return null;
    const m = {};
    openBugs.forEach((b) => { m[b.type || "Unknown"] = (m[b.type || "Unknown"] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [openBugs]);

  const attention = useMemo(() => {
    if (!openBugs) return null;
    return openBugs
      .filter((b) => b.severity === "Critical" || b.severity === "High")
      .sort((a, b) => (SEV_RANK[a.severity] - SEV_RANK[b.severity]) || ((b.defect_probability || 0) - (a.defect_probability || 0)))
      .slice(0, 5);
  }, [openBugs]);

  const openCritical = openBugs ? openBugs.filter((b) => b.severity === "Critical").length : null;
  const sevMax = bySeverity ? Math.max(1, ...Object.values(bySeverity)) : 1;
  const typeMax = byType && byType.length ? byType[0][1] : 1;

  let subtitle = "Here is how your projects are doing right now.";
  if (!loading && total_uploads === 0) subtitle = "Upload your first file and the AI will start detecting bugs for you.";
  else if (openCritical > 0) subtitle = `${openCritical} critical bug${openCritical === 1 ? " is" : "s are"} still open and need your attention.`;
  else if (openCritical === 0 && total_bugs > 0) subtitle = "No critical bugs are open. Nice work keeping things clean.";

  const openUpload = (r) => {
    if (!r.upload_id) { navigate("/history"); return; }
    navigate("/file-structure", { state: { file: { name: r.filename, uploadId: r.upload_id, type: r.file_type } } });
  };

  const kpis = [
    {
      to: "/tlu", tone: "k-blue", icon: <FaUpload />, label: "Files uploaded", value: total_uploads,
      meta: inProject ? "In this project" : "In your workspace", bar: progress.uploads,
    },
    {
      to: "/bd", tone: "k-orange", icon: <FaBug />, label: "Bugs detected", value: total_bugs,
      meta: `${lifecycle.open + lifecycle.progress} open · ${resolved} resolved`, bar: progress.bugs,
    },
    {
      to: "/cb", tone: "k-red", icon: <FaExclamationTriangle />, label: "Critical bugs", value: critical_bugs,
      meta: total_bugs ? `${progress.critical}% of all bugs` : "Nothing detected yet", bar: progress.critical,
    },
    {
      to: "/bss", tone: "k-green", icon: <FaCheckCircle />, label: "Bugs resolved", value: resolved,
      meta: lifeTotal ? `${resolvedPct}% resolution rate` : "Nothing to resolve yet", bar: resolvedPct,
    },
  ];

  return (
    <Sidebar>
      <div className="dx">
        {/* ── HERO ─────────────────────────────────────────── */}
        <section className="dx-hero dx-rise" aria-label="Welcome">
          <div className="dx-hero-text">
            <span className="dx-live">
              <span className={`dx-live-dot${offline ? " is-off" : ""}`} aria-hidden="true" />
              {offline ? "Reconnecting…" : "Live"}
              {updatedAt && !offline && (
                <span className="dx-live-time"> · updated {updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              )}
            </span>
            <h1>{greeting()}{firstName ? `, ${firstName}` : ""}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="dx-hero-actions">
            <button type="button" className="dx-btn dx-btn-light" onClick={() => navigate("/upload")}>
              <FaUpload aria-hidden="true" /> Upload files
            </button>
            <button type="button" className="dx-btn dx-btn-ghost" onClick={() => navigate("/reports")}>
              <FaClipboardList aria-hidden="true" /> Bug reports
            </button>
          </div>
        </section>

        {offline && (
          <div className="dx-banner" role="status">
            <FaExclamationTriangle aria-hidden="true" />
            <span>Can't reach the server right now. Showing the last numbers we have — retrying automatically.</span>
            <button type="button" onClick={() => { pullStats(); pullDetail(); }}>Retry now</button>
          </div>
        )}

        {/* ── KPI CARDS ────────────────────────────────────── */}
        <section className="dx-kpis" aria-label="Key numbers">
          {kpis.map((k, i) => (
            <Link key={k.label} to={k.to} className={`dx-kpi ${k.tone} dx-rise`} style={{ "--i": i + 1 }}>
              <span className="dx-kpi-head">
                <span className="dx-kpi-label">{k.label}</span>
                <span className="dx-kpi-icon" aria-hidden="true">{k.icon}</span>
              </span>
              {loading ? <Skel w="56%" h={32} /> : <span className="dx-kpi-value"><Num value={k.value} /></span>}
              {loading ? <Skel w="80%" h={12} /> : <span className="dx-kpi-meta">{k.meta}</span>}
              <span className="dx-kpi-bar" aria-hidden="true"><span style={{ width: `${loading ? 0 : Math.min(100, Math.max(0, k.bar || 0))}%` }} /></span>
              <span className="dx-kpi-go">View details <FaArrowRight aria-hidden="true" /></span>
            </Link>
          ))}
        </section>

        {/* ── BUG HEALTH + BREAKDOWN ───────────────────────── */}
        <div className="dx-grid">
          <section className="dx-panel dx-span-7 dx-rise" style={{ "--i": 5 }} aria-labelledby="dx-health">
            <header className="dx-panel-head">
              <div>
                <h2 id="dx-health">Bug health</h2>
                <p>Where every detected bug is in its life cycle</p>
              </div>
              <Link to="/bss" className="dx-link">Details <FaArrowRight aria-hidden="true" /></Link>
            </header>

            {loading ? (
              <div className="dx-health"><Skel w={168} h={168} style={{ borderRadius: "50%" }} /><div className="dx-legend"><Skel h={18} /><Skel h={18} /><Skel h={18} /></div></div>
            ) : lifeTotal === 0 ? (
              <EmptyState
                icon={<FaInbox />}
                title="No bugs yet"
                text="Upload a file and detected bugs will show up here with their status."
                action={<button type="button" className="dx-btn dx-btn-solid" onClick={() => navigate("/upload")}><FaUpload aria-hidden="true" /> Upload a file</button>}
              />
            ) : (
              <div className="dx-health">
                <div className="dx-donut-wrap">
                  <Donut
                    segments={segments}
                    total={lifeTotal}
                    label={`Bug status: ${segments.map((s) => `${s.value} ${s.label.toLowerCase()}`).join(", ")}`}
                  />
                  <div className="dx-donut-center">
                    <strong><Num value={lifeTotal} /></strong>
                    <span>bugs</span>
                  </div>
                </div>
                <ul className="dx-legend">
                  {segments.map((s) => (
                    <li key={s.key}>
                      <span className={`dx-dot ${s.tone}`} aria-hidden="true" />
                      <span className="dx-legend-label">{s.label}</span>
                      <span className="dx-legend-val">{s.value}</span>
                      <span className="dx-legend-pct">{Math.round((s.value / lifeTotal) * 100)}%</span>
                    </li>
                  ))}
                  <li className="dx-legend-note">
                    <FaCheckCircle aria-hidden="true" /> {resolvedPct}% of detected bugs are resolved
                  </li>
                </ul>
              </div>
            )}
          </section>

          <section className="dx-panel dx-span-5 dx-rise" style={{ "--i": 6 }} aria-labelledby="dx-break">
            <header className="dx-panel-head">
              <div>
                <h2 id="dx-break">Still open</h2>
                <p>Unresolved bugs by severity and type</p>
              </div>
              <Link to="/bd" className="dx-link">All bugs <FaArrowRight aria-hidden="true" /></Link>
            </header>

            {!bySeverity ? (
              <div className="dx-stack"><Skel h={14} /><Skel h={14} /><Skel h={14} /><Skel h={14} /></div>
            ) : openBugs.length === 0 ? (
              <EmptyState icon={<FaCheckCircle />} title="Nothing open" text={bugs.length ? "Every detected bug has been fixed or closed." : "Bugs will be listed here as soon as files are analyzed."} />
            ) : (
              <>
                <h3 className="dx-sub">By severity</h3>
                <ul className="dx-bars">
                  {SEVERITIES.map((s) => (
                    <BarRow key={s.key} label={s.key} value={bySeverity[s.key] || 0} max={sevMax} tone={s.tone} />
                  ))}
                </ul>
                <h3 className="dx-sub">Top bug types</h3>
                <ul className="dx-bars">
                  {byType.map(([t, n]) => <BarRow key={t} label={t} value={n} max={typeMax} tone="bar-type" />)}
                </ul>
              </>
            )}
          </section>
        </div>

        {/* ── NEEDS ATTENTION + RECENT UPLOADS ─────────────── */}
        <div className="dx-grid">
          <section className="dx-panel dx-span-7 dx-rise" style={{ "--i": 7 }} aria-labelledby="dx-attn">
            <header className="dx-panel-head">
              <div>
                <h2 id="dx-attn">Needs attention</h2>
                <p>Open critical and high-severity bugs</p>
              </div>
              <Link to="/cb" className="dx-link">Critical bugs <FaArrowRight aria-hidden="true" /></Link>
            </header>

            {!attention ? (
              <div className="dx-stack"><Skel h={52} /><Skel h={52} /><Skel h={52} /></div>
            ) : attention.length === 0 ? (
              <EmptyState
                icon={<FaCheckCircle />}
                title={bugs && bugs.length ? "All clear" : "No bugs to review"}
                text={bugs && bugs.length ? "No critical or high-severity bugs are open right now." : "Once files are analyzed, the most urgent bugs appear here."}
              />
            ) : (
              <ul className="dx-list">
                {attention.map((b) => (
                  <li key={b._id}>
                    <button type="button" className="dx-row" onClick={() => navigate("/bd")}>
                      <span className={`dx-sev-tile sev-${(b.severity || "").toLowerCase()}`} aria-hidden="true"><FaBug /></span>
                      <span className="dx-row-main">
                        <span className="dx-row-title">{b.type || "Bug"} bug <span className={`dx-chip sev-${(b.severity || "").toLowerCase()}`}><i aria-hidden="true" />{b.severity}</span></span>
                        <span className="dx-row-sub" title={`${b.file}:${b.line_number}`}>
                          {baseName(b.file)}{b.line_number ? `:${b.line_number}` : ""} · {b.status || "Open"}
                        </span>
                      </span>
                      <FaArrowRight className="dx-row-go" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="dx-panel dx-span-5 dx-rise" style={{ "--i": 8 }} aria-labelledby="dx-recent">
            <header className="dx-panel-head">
              <div>
                <h2 id="dx-recent">Recent uploads</h2>
                <p>Your latest analyzed files</p>
              </div>
              <Link to="/history" className="dx-link">History <FaArrowRight aria-hidden="true" /></Link>
            </header>

            {!history ? (
              <div className="dx-stack"><Skel h={52} /><Skel h={52} /><Skel h={52} /></div>
            ) : history.length === 0 ? (
              <EmptyState
                icon={<FaUpload />}
                title="No uploads yet"
                text="Your analyzed files will be listed here."
                action={<button type="button" className="dx-btn dx-btn-solid" onClick={() => navigate("/upload")}><FaUpload aria-hidden="true" /> Upload a file</button>}
              />
            ) : (
              <ul className="dx-list">
                {history.slice(0, 5).map((r) => (
                  <li key={r._id}>
                    <button type="button" className="dx-row" onClick={() => openUpload(r)}>
                      <span className="dx-file-tile" aria-hidden="true">{fileIcon(r.file_type)}</span>
                      <span className="dx-row-main">
                        <span className="dx-row-title" title={r.filename}>{r.filename}</span>
                        <span className="dx-row-sub">
                          {[r.file_type, fmtSize(r.file_size), timeAgo(r.analyzed_on)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {r.total_bugs > 0 ? (
                        <span className={`dx-pill ${r.critical_bugs > 0 ? "is-red" : ""}`}>
                          {r.total_bugs} bug{r.total_bugs === 1 ? "" : "s"}
                        </span>
                      ) : (
                        <span className="dx-pill is-green">Clean</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* ── HOW IT WORKS ─────────────────────────────────── */}
        <section className="dx-panel dx-rise" style={{ "--i": 9 }} aria-labelledby="dx-how">
          <header className="dx-panel-head">
            <div>
              <h2 id="dx-how">How this platform works</h2>
              <p>From file upload to bug resolution in seven steps</p>
            </div>
            <button type="button" className="dx-toggle" onClick={toggleSteps} aria-expanded={showSteps} aria-controls="dx-steps">
              {showSteps ? "Hide steps" : "Show steps"} <FaChevronDown className={showSteps ? "is-up" : ""} aria-hidden="true" />
            </button>
          </header>
          {showSteps && (
            <ol className="dx-steps" id="dx-steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className="dx-step" style={{ "--i": i }}>
                  <span className={`dx-step-icon ${s.tone}`} aria-hidden="true">{s.icon}</span>
                  <span className="dx-step-text">
                    <span className="dx-step-no">Step {i + 1}</span>
                    <strong>{s.title}</strong>
                    <span>{s.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* ── SMART ASSISTANCE + AI BUG FIXER ──────────────── */}
        <div className="dx-grid">
          <section className="dx-panel dx-span-6 dx-assist dx-rise" style={{ "--i": 10 }} aria-labelledby="dx-smart">
            <span className="dx-assist-icon" aria-hidden="true"><FaUserTie /></span>
            <div>
              <h2 id="dx-smart">Smart assistance</h2>
              <p>If a bug can't be resolved after several attempts, the platform tells you which role is responsible, so you know whether it is your task or needs another expert's attention.</p>
            </div>
          </section>

          <section className="dx-panel dx-span-6 dx-aifix dx-rise" style={{ "--i": 11 }} aria-labelledby="dx-ai">
            <span className="dx-aifix-icon" aria-hidden="true"><FaMagic /></span>
            <div className="dx-aifix-body">
              <h2 id="dx-ai">
                AI Bug Fixer{" "}
                {ai?.subscribed ? <span className="dx-tag"><FaCrown aria-hidden="true" /> Bug Plus</span> : null}
              </h2>
              <p>
                {ai?.subscribed
                  ? "Pick a file, a folder or a zip and let Claude fix the flagged bugs. Every change is backed up and can be undone."
                  : "Let Claude fix flagged bugs in one click, with backups and one-click undo. Included with Bug Plus."}
              </p>
              {ai?.subscribed && ai.daily_limit ? (
                <div className="dx-usage" aria-label={`${ai.daily_used} of ${ai.daily_limit} AI-fixed files used today`}>
                  <span className="dx-usage-bar"><span style={{ width: `${Math.min(100, (ai.daily_used / ai.daily_limit) * 100)}%` }} /></span>
                  <span>{ai.daily_used} / {ai.daily_limit} files today</span>
                </div>
              ) : null}
              <button
                type="button"
                className="dx-btn dx-btn-ai"
                onClick={() => navigate(ai?.subscribed ? "/upload" : "/bug-plus")}
              >
                {ai?.subscribed ? <><FaBolt aria-hidden="true" /> Fix bugs with AI</> : <><FaCrown aria-hidden="true" /> Unlock with Bug Plus</>}
              </button>
            </div>
          </section>
        </div>
      </div>
    </Sidebar>
  );
}

export default Dashboard;
