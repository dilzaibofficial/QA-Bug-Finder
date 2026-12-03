import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
// history.css defines a few generic class names (.search-box, .h-icon, .status …) that other pages
// still pick up through the shared CSS bundle — keep the import; the new look lives in historyx.css.
import "./history.css";
import "./historyx.css";
import {
  FaUpload, FaSearch, FaTimes, FaEye, FaRegStickyNote, FaStar, FaRegStar, FaTrashAlt,
  FaFileCode, FaFileArchive, FaFileAlt, FaCommentDots, FaInbox, FaUndo, FaChevronRight,
  FaCheckCircle, FaSyncAlt, FaExclamationTriangle, FaCalendarAlt, FaSortAmountDown,
} from "react-icons/fa";
import { getHistory, getHistoryStats, deleteHistory, toggleStar, restoreHistory } from "../api";
import { onBugsChanged } from "../socket";

/* ── helpers ──────────────────────────────────────────────────────────────── */
// API timestamps are naive UTC (no "Z") — read them as UTC so local times are right.
const parseUtc = (s) => {
  if (!s) return null;
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmtWhen = (d) =>
  d ? d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const dayDiff = (d) => Math.round((startOfDay(new Date()) - startOfDay(d)) / 864e5);
const timeAgo = (d) => {
  if (!d) return "";
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const days = Math.floor(s / 86400);
  return days < 45 ? `${days}d ago` : `${Math.floor(days / 30)}mo ago`;
};
const extOf = (name = "") => (String(name).includes(".") ? String(name).split(".").pop() : "").toUpperCase();
const typeOf = (it) => String(it.file_type || extOf(it.filename) || "FILE").toUpperCase();
const statusKey = (s) => String(s || "completed").toLowerCase().trim().replace(/\s+/g, "-");
const statusLabel = (k) => k.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
const shortId = (id) => `#${String(id || "").slice(-8)}`;

const CODE_TYPES = new Set(["PY", "JS", "JSX", "TS", "TSX", "JAVA", "CPP", "C", "CS", "GO", "RB", "PHP", "KT", "SWIFT", "HTML", "CSS"]);
const toneOf = (type) => (type === "ZIP" ? "zip" : CODE_TYPES.has(type) ? "code" : "text");
const FileIcon = ({ tone }) => (tone === "zip" ? <FaFileArchive /> : tone === "code" ? <FaFileCode /> : <FaFileAlt />);

const STATUS_ORDER = ["completed", "processing", "in-progress", "pending", "failed"];
const RANGES = [
  { v: "all", label: "Any time" },
  { v: "today", label: "Today" },
  { v: "7", label: "Last 7 days" },
  { v: "30", label: "Last 30 days" },
];
const SORTS = [
  { v: "new", label: "Newest first" },
  { v: "old", label: "Oldest first" },
  { v: "bugs", label: "Most bugs" },
  { v: "crit", label: "Most critical" },
  { v: "name", label: "Name A–Z" },
];

const inRange = (it, range) => {
  if (range === "all") return true;
  const d = parseUtc(it.analyzed_on);
  if (!d) return false;
  const diff = dayDiff(d);
  return range === "today" ? diff <= 0 : diff < Number(range);
};
const groupLabel = (it) => {
  const d = parseUtc(it.analyzed_on);
  if (!d) return "Older";
  const diff = dayDiff(d);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 8) return "Last 7 days";
  if (diff < 31) return "Last 30 days";
  return "Older";
};

/* ── page ─────────────────────────────────────────────────────────────────── */
function History() {
  const navigate = useNavigate();
  const [data, setData]         = useState([]);
  const [hstats, setHstats]     = useState({ total_files: 0, starred_files: 0, deleted_files: 0, notes_comments: 0 });
  const [loading, setLoading]   = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch]     = useState("");
  const [status, setStatus]     = useState("all");
  const [type, setType]         = useState("all");
  const [range, setRange]       = useState("all");
  const [sort, setSort]         = useState("new");
  const [starredOnly, setStarredOnly] = useState(false);
  const [toast, setToast]       = useState(null); // { kind: "ok" | "error", text, undo?: () => void }
  const toastTimer = useRef(null);
  const mutations = useRef(0); // bumps on every local change so an older in-flight refresh can't undo it

  const userId = localStorage.getItem("user_id") || "demo_user";

  const showToast = useCallback((t, ms = 4500) => {
    clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const fetchData = useCallback((silent) => {
    if (!silent) setLoading(true);
    const started = mutations.current;
    Promise.all([getHistory(userId, {}), getHistoryStats(userId)])
      .then(([hist, stats]) => {
        if (started !== mutations.current) return; // something changed locally meanwhile — next refresh will catch up
        if (hist.error) { setLoadError(true); return; }
        setLoadError(false);
        setData(hist.history || []);
        if (!stats.error) setHstats(stats);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [userId]);

  // Real-time: poll, refresh when the tab comes back, and refresh on bug changes (AI Bug Fixer etc.)
  useEffect(() => {
    fetchData(false);
    const id = setInterval(() => { if (!document.hidden) fetchData(true); }, 6000);
    const onVisible = () => { if (!document.hidden) fetchData(true); };
    document.addEventListener("visibilitychange", onVisible);
    const off = onBugsChanged(() => fetchData(true));
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVisible); off(); };
  }, [fetchData]);

  /* ── filtering ── */
  const q = search.trim().toLowerCase();
  const pass = useCallback((it, skip) => {
    if (q && !(String(it.filename || "").toLowerCase().includes(q) || String(it._id).toLowerCase().includes(q))) return false;
    if (skip !== "status" && status !== "all" && statusKey(it.status) !== status) return false;
    if (skip !== "type" && type !== "all" && typeOf(it) !== type) return false;
    if (skip !== "star" && starredOnly && !it.starred) return false;
    return inRange(it, range);
  }, [q, status, type, starredOnly, range]);

  const filtered = useMemo(() => data.filter((it) => pass(it)), [data, pass]);

  // chips: what you would get by clicking them, given the other active filters
  const statusChips = useMemo(() => {
    const keys = [...new Set([...data.map((d) => statusKey(d.status)), ...(status !== "all" ? [status] : [])])]
      .sort((a, b) => (STATUS_ORDER.indexOf(a) + 99) % 99 - (STATUS_ORDER.indexOf(b) + 99) % 99 || a.localeCompare(b));
    return keys.map((k) => ({ k, n: data.filter((d) => pass(d, "status") && statusKey(d.status) === k).length }));
  }, [data, pass, status]);
  const typeChips = useMemo(() => {
    const keys = [...new Set([...data.map(typeOf), ...(type !== "all" ? [type] : [])])].sort();
    return keys.map((k) => ({ k, n: data.filter((d) => pass(d, "type") && typeOf(d) === k).length }));
  }, [data, pass, type]);
  const allStatusN = data.filter((d) => pass(d, "status")).length;
  const allTypeN   = data.filter((d) => pass(d, "type")).length;
  const starredN   = data.filter((d) => pass(d, "star") && d.starred).length;

  const sorted = useMemo(() => {
    const t = (it) => parseUtc(it.analyzed_on)?.getTime() ?? 0;
    const list = [...filtered];
    if (sort === "old") list.sort((a, b) => t(a) - t(b));
    else if (sort === "bugs") list.sort((a, b) => (b.total_bugs || 0) - (a.total_bugs || 0) || t(b) - t(a));
    else if (sort === "crit") list.sort((a, b) => (b.critical_bugs || 0) - (a.critical_bugs || 0) || t(b) - t(a));
    else if (sort === "name") list.sort((a, b) => String(a.filename).localeCompare(String(b.filename)));
    else list.sort((a, b) => t(b) - t(a));
    return list;
  }, [filtered, sort]);

  // by-date section headers only make sense when sorted by date
  const groups = useMemo(() => {
    if (sort !== "new" && sort !== "old") return [{ label: null, items: sorted }];
    const out = [];
    sorted.forEach((it) => {
      const label = groupLabel(it);
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push(it);
    });
    return out;
  }, [sorted, sort]);

  const filtersActive = Boolean(q) || status !== "all" || type !== "all" || range !== "all" || starredOnly;
  const clearFilters = () => { setSearch(""); setStatus("all"); setType("all"); setRange("all"); setStarredOnly(false); };

  /* ── actions ── */
  const openFile = (it) => {
    if (!it.upload_id) return;
    navigate("/file-structure", { state: { file: { name: it.filename, uploadId: it.upload_id } } });
  };
  const addNote = (it) => navigate("/notes", { state: { prefillFile: it.filename } });

  const handleStar = async (it) => {
    mutations.current += 1;
    const next = !it.starred;
    setData((list) => list.map((r) => (r._id === it._id ? { ...r, starred: next } : r)));
    setHstats((s) => ({ ...s, starred_files: Math.max(0, (s.starred_files || 0) + (next ? 1 : -1)) }));
    try {
      const res = await toggleStar(it._id);
      if (res.error) throw new Error(res.error);
      setData((list) => list.map((r) => (r._id === it._id ? { ...r, starred: res.starred } : r)));
    } catch {
      setData((list) => list.map((r) => (r._id === it._id ? { ...r, starred: it.starred } : r)));
      setHstats((s) => ({ ...s, starred_files: Math.max(0, (s.starred_files || 0) + (next ? -1 : 1)) }));
      showToast({ kind: "error", text: "Couldn't update the star — please try again." });
    } finally {
      mutations.current += 1;
      fetchData(true);
    }
  };

  const handleDelete = async (it) => {
    mutations.current += 1;
    setData((list) => list.filter((r) => r._id !== it._id));
    setHstats((s) => ({
      ...s,
      total_files: Math.max(0, (s.total_files || 0) - 1),
      deleted_files: (s.deleted_files || 0) + 1,
      starred_files: Math.max(0, (s.starred_files || 0) - (it.starred ? 1 : 0)),
    }));
    try {
      const res = await deleteHistory(it._id);
      if (res.error) throw new Error(res.error);
      showToast({
        kind: "ok",
        text: `Moved “${it.filename}” to Deleted files`,
        undo: async () => {
          mutations.current += 1;
          try { await restoreHistory(it._id); } finally { mutations.current += 1; fetchData(true); }
          setToast(null);
        },
      }, 7000);
    } catch {
      showToast({ kind: "error", text: "Couldn't delete that file — please try again." });
    } finally {
      mutations.current += 1;
      fetchData(true);
    }
  };

  const tiles = [
    { key: "total",   label: "Files analyzed",   value: hstats.total_files,   tone: "blue",   icon: <FaFileCode />,    to: null },
    { key: "notes",   label: "Notes & comments", value: hstats.notes_comments, tone: "violet", icon: <FaCommentDots />, to: "/notes" },
    { key: "starred", label: "Starred files",    value: hstats.starred_files, tone: "amber",  icon: <FaStar />,        to: "/starred" },
    { key: "deleted", label: "Deleted files",    value: hstats.deleted_files, tone: "red",    icon: <FaTrashAlt />,    to: "/deleted" },
  ];

  const showSkeleton = loading && data.length === 0;

  return (
    <Sidebar>
      <div className="hx">

        {/* ── HEADER ── */}
        <header className="hx-top hx-rise">
          <div className="hx-top-text">
            <h1>Analysis history</h1>
            <p>Every file you've analyzed — search it, star it, reopen it or clean it up.</p>
          </div>
          <button type="button" className="hx-btn hx-btn-solid" onClick={() => navigate("/upload")}>
            <FaUpload aria-hidden="true" /> Analyze a file
          </button>
        </header>

        {/* ── STAT TILES ── */}
        <section className="hx-tiles hx-rise" style={{ "--i": 1 }} aria-label="History summary">
          {tiles.map((t) => {
            const body = (
              <>
                <span className="hx-tile-icon" aria-hidden="true">{t.icon}</span>
                <span className="hx-tile-label">{t.label}</span>
                <strong>{t.value ?? 0}</strong>
                {t.to && <span className="hx-tile-go" aria-hidden="true">View <FaChevronRight /></span>}
              </>
            );
            return t.to ? (
              <button key={t.key} type="button" className={`hx-tile is-link hxt-${t.tone}`} onClick={() => navigate(t.to)}>{body}</button>
            ) : (
              <div key={t.key} className={`hx-tile hxt-${t.tone}`}>{body}</div>
            );
          })}
        </section>

        {/* ── FILTERS ── */}
        {(data.length > 0 || loading) && (
        <section className="hx-toolbar hx-rise" style={{ "--i": 2 }} aria-label="Filters">
          <label className="hx-search">
            <FaSearch aria-hidden="true" />
            <input
              type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by file name or ID" aria-label="Search history"
            />
            {search && (
              <button type="button" className="hx-search-x" aria-label="Clear search" onClick={() => setSearch("")}>
                <FaTimes aria-hidden="true" />
              </button>
            )}
          </label>

          <div className="hx-selects">
            <label className="hx-select">
              <FaCalendarAlt aria-hidden="true" /><span>Date</span>
              <select value={range} aria-label="Date range" onChange={(e) => setRange(e.target.value)}>
                {RANGES.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
              </select>
            </label>
            <label className="hx-select">
              <FaSortAmountDown aria-hidden="true" /><span>Sort</span>
              <select value={sort} aria-label="Sort order" onChange={(e) => setSort(e.target.value)}>
                {SORTS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
              </select>
            </label>
          </div>

          <div className="hx-filter-groups">
            <div className="hx-fgroup">
              <div className="hx-glabel" id="hx-st-label">Status</div>
              <div className="hx-seg" role="group" aria-labelledby="hx-st-label">
                <button type="button" aria-pressed={status === "all"} className={`hx-chip${status === "all" ? " on" : ""}`} onClick={() => setStatus("all")}>
                  All<span>{allStatusN}</span>
                </button>
                {statusChips.map(({ k, n }) => (
                  <button key={k} type="button" aria-pressed={status === k} className={`hx-chip hxs-${k}${status === k ? " on" : ""}`} onClick={() => setStatus(k)}>
                    <i aria-hidden="true" />{statusLabel(k)}<span>{n}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="hx-fgroup">
              <div className="hx-glabel" id="hx-ty-label">Type</div>
              <div className="hx-seg" role="group" aria-labelledby="hx-ty-label">
                <button type="button" aria-pressed={type === "all"} className={`hx-chip${type === "all" ? " on" : ""}`} onClick={() => setType("all")}>
                  All<span>{allTypeN}</span>
                </button>
                {typeChips.map(({ k, n }) => (
                  <button key={k} type="button" aria-pressed={type === k} className={`hx-chip${type === k ? " on" : ""}`} onClick={() => setType(k)}>
                    {k}<span>{n}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="hx-fgroup hx-fgroup-end">
              <button type="button" aria-pressed={starredOnly} className={`hx-chip hx-chip-star${starredOnly ? " on" : ""}`} onClick={() => setStarredOnly((v) => !v)}>
                {starredOnly ? <FaStar aria-hidden="true" /> : <FaRegStar aria-hidden="true" />} Starred<span>{starredN}</span>
              </button>
              {filtersActive && (
                <button type="button" className="hx-link-btn" onClick={clearFilters}>
                  <FaTimes aria-hidden="true" /> Clear filters
                </button>
              )}
            </div>
          </div>
        </section>
        )}

        {/* ── RESULTS ── */}
        <section className="hx-results hx-rise" style={{ "--i": 3 }} aria-label="Analysis history" aria-busy={loading}>
          {!showSkeleton && data.length > 0 && (
            <p className="hx-count" aria-live="polite">
              Showing <strong>{sorted.length}</strong> of <strong>{data.length}</strong> file{data.length === 1 ? "" : "s"}
            </p>
          )}

          {showSkeleton ? (
            <ul className="hx-list" aria-hidden="true">
              {Array.from({ length: 5 }).map((_, i) => <li key={i} className="hx-skel" />)}
            </ul>
          ) : loadError && data.length === 0 ? (
            <div className="hx-empty" role="alert">
              <span className="hx-empty-icon is-bad"><FaExclamationTriangle aria-hidden="true" /></span>
              <h2>Couldn't load your history</h2>
              <p>Check your connection and try again.</p>
              <button type="button" className="hx-btn hx-btn-solid" onClick={() => fetchData(false)}>
                <FaSyncAlt aria-hidden="true" /> Retry
              </button>
            </div>
          ) : data.length === 0 ? (
            <div className="hx-empty">
              <span className="hx-empty-icon"><FaInbox aria-hidden="true" /></span>
              <h2>No analyses yet</h2>
              <p>Upload a code file, log or ZIP and it will appear here with its bugs, status and date.</p>
              <button type="button" className="hx-btn hx-btn-solid" onClick={() => navigate("/upload")}>
                <FaUpload aria-hidden="true" /> Analyze your first file
              </button>
            </div>
          ) : sorted.length === 0 ? (
            <div className="hx-empty">
              <span className="hx-empty-icon"><FaSearch aria-hidden="true" /></span>
              <h2>No files match your filters</h2>
              <p>Try a different search term, or clear the filters to see everything.</p>
              <button type="button" className="hx-btn hx-btn-outline" onClick={clearFilters}>
                <FaTimes aria-hidden="true" /> Clear filters
              </button>
            </div>
          ) : (
            <>
              <div className="hx-cols" aria-hidden="true">
                <span>File</span><span>Type</span><span>Analyzed</span><span>Bugs</span><span>Status</span><span>Actions</span>
              </div>
              {groups.map((g, gi) => (
                <div className="hx-group" key={g.label || `g${gi}`}>
                  {g.label && <h3 className="hx-gh">{g.label}<span>{g.items.length}</span></h3>}
                  <ul className="hx-list">
                    {g.items.map((it) => (
                      <HistoryRow key={it._id} it={it} onOpen={openFile} onNote={addNote} onStar={handleStar} onDelete={handleDelete} />
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}
        </section>
      </div>

      {/* ── TOAST ── */}
      <div className="hx-toast-zone" role="status" aria-live="polite">
        {toast && (
          <div className={`hx-toast is-${toast.kind}`}>
            {toast.kind === "error" ? <FaExclamationTriangle aria-hidden="true" /> : <FaCheckCircle aria-hidden="true" />}
            <span className="hx-toast-text">{toast.text}</span>
            {toast.undo && (
              <button type="button" className="hx-toast-btn" onClick={toast.undo}><FaUndo aria-hidden="true" /> Undo</button>
            )}
            <button type="button" className="hx-toast-x" aria-label="Dismiss" onClick={() => setToast(null)}><FaTimes aria-hidden="true" /></button>
          </div>
        )}
      </div>
    </Sidebar>
  );
}

/* ── one history entry (table row on wide screens, card on narrow ones) ───── */
function HistoryRow({ it, onOpen, onNote, onStar, onDelete }) {
  const type = typeOf(it);
  const tone = toneOf(type);
  const sKey = statusKey(it.status);
  const when = parseUtc(it.analyzed_on);
  const total = typeof it.total_bugs === "number" ? it.total_bugs : null;
  const crit = it.critical_bugs || 0;
  const critPct = total ? Math.min(100, Math.round((crit / total) * 100)) : 0;
  const canOpen = Boolean(it.upload_id);

  return (
    <li className={`hx-row hxs-${sKey}`}>
      <div className="hx-c hx-c-file">
        <span className={`hx-ficon hxtone-${tone}`} aria-hidden="true"><FileIcon tone={tone} /></span>
        <div className="hx-fmain">
          <button
            type="button" className="hx-fname" disabled={!canOpen} onClick={() => onOpen(it)}
            title={canOpen ? `Open ${it.filename}` : it.filename}
          >
            {it.filename}
          </button>
          <span className="hx-fid" title={it._id}>{shortId(it._id)}</span>
        </div>
      </div>

      <div className="hx-meta">
        <div className="hx-c hx-c-type"><span className={`hx-type hxtone-${tone}`}>{type}</span></div>

        <div className="hx-c hx-c-when">
          <span className="hx-when-main">{fmtWhen(when)}</span>
          {when && <span className="hx-when-sub">{timeAgo(when)}</span>}
        </div>

        <div className={`hx-c hx-c-bugs${total === null ? " is-empty" : ""}`}>
          {total === null ? (
            <span className="hx-muted">—</span>
          ) : total === 0 ? (
            <span className="hx-clean"><FaCheckCircle aria-hidden="true" /> No bugs</span>
          ) : (
            <>
              <span className="hx-bugs-line"><strong>{total}</strong> bug{total === 1 ? "" : "s"}</span>
              <span className="hx-bugs-bar" role="img" aria-label={`${crit} of ${total} bugs are critical`}>
                <span style={{ width: `${crit ? Math.max(6, critPct) : 0}%` }} />
              </span>
              <span className={`hx-crit${crit ? " has" : ""}`}>{crit} critical</span>
            </>
          )}
        </div>

        <div className="hx-c hx-c-status">
          <span className={`hx-status hxs-${sKey}`}>
            {sKey === "processing" || sKey === "in-progress" ? <FaSyncAlt className="is-spin" aria-hidden="true" /> : <i aria-hidden="true" />}
            {statusLabel(sKey)}
          </span>
        </div>
      </div>

      <div className="hx-c hx-c-act">
        <button type="button" className="hx-ib" disabled={!canOpen} onClick={() => onOpen(it)} title="View file" aria-label={`View ${it.filename}`}>
          <FaEye aria-hidden="true" /><span className="hx-ib-l">View</span>
        </button>
        <button type="button" className="hx-ib" onClick={() => onNote(it)} title="Add a note for this file" aria-label={`Add a note for ${it.filename}`}>
          <FaRegStickyNote aria-hidden="true" /><span className="hx-ib-l">Note</span>
        </button>
        <button
          type="button" className={`hx-ib hx-star${it.starred ? " on" : ""}`} aria-pressed={Boolean(it.starred)}
          onClick={() => onStar(it)} title={it.starred ? "Remove star" : "Star this file"} aria-label={`${it.starred ? "Unstar" : "Star"} ${it.filename}`}
        >
          {it.starred ? <FaStar aria-hidden="true" /> : <FaRegStar aria-hidden="true" />}<span className="hx-ib-l">{it.starred ? "Starred" : "Star"}</span>
        </button>
        <button type="button" className="hx-ib hx-del" onClick={() => onDelete(it)} title="Move to Deleted files" aria-label={`Delete ${it.filename}`}>
          <FaTrashAlt aria-hidden="true" /><span className="hx-ib-l">Delete</span>
        </button>
      </div>
    </li>
  );
}

export default History;
