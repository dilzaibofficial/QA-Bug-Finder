import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  FaMagic, FaCrown, FaCheck, FaTimes, FaClock, FaMinus, FaUndo, FaDownload, FaChevronDown,
  FaChevronRight, FaExclamationTriangle, FaBolt, FaShieldAlt, FaCodeBranch, FaInfoCircle,
} from "react-icons/fa";
import {
  aiFixStatus, aiFixPlan, aiFixStart, aiFixJob, aiFixLatest, aiFixDiff, aiFixUndo, getDownloadUrl,
} from "../api";
import "./aifix.css";

/* AI Bug Fixer — one modal used from the Upload page, File Structure and the Code Viewer.
   Flow:  check Bug Plus → free preview of what will be sent → run (polled) → results with diff + undo.
   `paths`: null = "everything the ML model flagged"; ["a.py", …] = exactly those files. */

const SEVERITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const DIFF_LINE_CAP = 400;

const STATUS_META = {
  queued:    { label: "Waiting",       icon: <FaClock aria-hidden="true" /> },
  fixing:    { label: "Fixing…",       icon: <span className="af-spin" aria-hidden="true" /> },
  fixed:     { label: "Fixed",         icon: <FaCheck aria-hidden="true" /> },
  unchanged: { label: "No bugs found", icon: <FaMinus aria-hidden="true" /> },
  skipped:   { label: "Skipped",       icon: <FaMinus aria-hidden="true" /> },
  failed:    { label: "Failed",        icon: <FaTimes aria-hidden="true" /> },
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function topSeverity(bugs = []) {
  return bugs.reduce((best, b) => (best === null || (SEVERITY_RANK[b.severity] ?? 9) < (SEVERITY_RANK[best] ?? 9) ? b.severity : best), null);
}

/* The entry button — same look everywhere (purple "AI" identity). */
export function AIFixButton({ onClick, children = "AI Bug Fixer", disabled, locked, compact, title, className = "" }) {
  return (
    <button
      type="button"
      className={`af-btn${compact ? " compact" : ""}${locked ? " locked" : ""} ${className}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {locked ? <FaCrown aria-hidden="true" /> : <FaMagic aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

function DiffView({ text }) {
  const lines = useMemo(() => (text || "").split("\n"), [text]);
  const shown = lines.slice(0, DIFF_LINE_CAP);
  return (
    <pre className="af-diff" tabIndex={0} aria-label="Changes made to this file">
      {shown.map((l, i) => {
        const kind = l.startsWith("@@") ? "hunk" : l.startsWith("+++") || l.startsWith("---") ? "meta" : l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : "ctx";
        return <span key={i} className={`af-dl ${kind}`}>{l || " "}</span>;
      })}
      {lines.length > DIFF_LINE_CAP && <span className="af-dl meta">… {lines.length - DIFF_LINE_CAP} more lines not shown</span>}
    </pre>
  );
}

export default function AIFixPanel({ open, onClose, uploadId, filename, paths = null, scopeLabel = "", autoStart = false, onFinished }) {
  const navigate = useNavigate();
  const userId = localStorage.getItem("user_id") || "";
  const userName = localStorage.getItem("user_name") || "You";

  const [phase, setPhase] = useState("loading"); // loading | locked | unavailable | plan | running | done | error
  const [status, setStatus] = useState(null);
  const [plan, setPlan] = useState(null);
  const [job, setJob] = useState(null);
  const [lastJob, setLastJob] = useState(null);
  const [message, setMessage] = useState("");
  const [starting, setStarting] = useState(false);
  const [showAllTargets, setShowAllTargets] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [diffs, setDiffs] = useState({}); // path -> { open, loading, text }
  const [undoing, setUndoing] = useState(false);
  const [undoNote, setUndoNote] = useState(null); // { ok, text }
  const [conflict, setConflict] = useState(null); // { paths: [...] }

  const dialogRef = useRef(null);
  const returnFocusRef = useRef(null);
  const onFinishedRef = useRef(onFinished);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onFinishedRef.current = onFinished; onCloseRef.current = onClose; }, [onFinished, onClose]);

  const pathsKey = JSON.stringify(paths);
  const jobId = job?.job_id;

  /* ── attach to a running job: poll until it finishes ─────────────────── */
  const attach = useCallback((id) => {
    setJob({ job_id: id, status: "running", files: [] });
    setPhase("running");
  }, []);

  const start = useCallback(async () => {
    setStarting(true);
    setMessage("");
    try {
      const res = await aiFixStart(userId, userName, uploadId, paths);
      if (res.code === "bug_plus_required") { setPhase("locked"); return; }
      if (res.code === "ai_unavailable") { setMessage(res.error); setPhase("unavailable"); return; }
      if (res.code === "already_running" && res.job_id) { attach(res.job_id); return; }
      if (res.error || !res.job_id) { setMessage(res.error || "Couldn't start the AI fix."); setPhase((p) => (p === "plan" ? "plan" : "error")); return; }
      attach(res.job_id);
    } catch {
      setMessage("Couldn't reach the server. Please try again.");
      setPhase((p) => (p === "plan" ? "plan" : "error"));
    } finally {
      setStarting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, userName, uploadId, pathsKey, attach]);

  /* ── open: status → (resume | plan) ──────────────────────────────────── */
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setPhase("loading"); setStatus(null); setPlan(null); setJob(null); setLastJob(null);
    setMessage(""); setDiffs({}); setUndoNote(null); setConflict(null);
    setShowAllTargets(false); setShowSkipped(false);

    (async () => {
      try {
        const st = await aiFixStatus(userId);
        if (cancelled) return;
        setStatus(st);
        if (st.error) { setMessage(st.error); setPhase("error"); return; }
        if (!st.subscribed) { setPhase("locked"); return; }

        const latest = await aiFixLatest(uploadId, userId);
        if (cancelled) return;
        if (latest.job?.status === "running") { setJob(latest.job); setPhase("running"); return; }
        if (latest.job && latest.job.files?.some((f) => !f.undone && (f.status === "fixed" || (f.status === "unchanged" && f.resolved_bugs > 0)))) setLastJob(latest.job);

        if (!st.configured) {
          setMessage(st.reason === "old_sdk"
            ? "The server needs its AI package updated (pip install -r requirements.txt)."
            : "The Claude API key hasn't been added to the server yet.");
          setPhase("unavailable");
          return;
        }
        const pl = await aiFixPlan(userId, uploadId, paths);
        if (cancelled) return;
        if (pl.error) { setMessage(pl.error); setPhase("error"); return; }
        setPlan(pl);
        if (autoStart && pl.targets.length) { start(); return; }
        setPhase("plan");
      } catch {
        if (!cancelled) { setMessage("Couldn't reach the server. Please try again."); setPhase("error"); }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, uploadId, pathsKey]);

  /* ── poll the running job ────────────────────────────────────────────── */
  useEffect(() => {
    if (!open || phase !== "running" || !jobId) return undefined;
    let stop = false;
    let timer;
    let fails = 0;
    const tick = async () => {
      try {
        const j = await aiFixJob(jobId, userId);
        if (stop) return;
        if (j.error) throw new Error(j.error);
        fails = 0;
        setJob(j);
        if (j.status !== "running") {
          setPhase("done");
          onFinishedRef.current?.(j);
          return;
        }
      } catch {
        if (stop) return;
        fails += 1;
        if (fails >= 6) {
          setMessage("Lost connection to the server. The fix may still be running — reopen AI Bug Fixer in a moment to check.");
          setPhase("error");
          return;
        }
      }
      timer = setTimeout(tick, fails ? 3000 : 1400);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [open, phase, jobId, userId]);

  /* ── modal behaviour: scroll lock, Escape, focus trap + restore ──────── */
  useEffect(() => {
    if (!open) return undefined;
    returnFocusRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = setTimeout(() => dialogRef.current?.focus(), 30);

    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); onCloseRef.current(); return; }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const f = dialogRef.current.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      returnFocusRef.current?.focus?.();
    };
  }, [open]);

  /* ── diff + undo ─────────────────────────────────────────────────────── */
  const toggleDiff = async (path) => {
    const cur = diffs[path];
    if (cur) { setDiffs((d) => ({ ...d, [path]: { ...cur, open: !cur.open } })); return; }
    setDiffs((d) => ({ ...d, [path]: { open: true, loading: true, text: "" } }));
    try {
      const res = await aiFixDiff(jobId, path, userId);
      setDiffs((d) => ({ ...d, [path]: { open: true, loading: false, text: res.diff || "", error: res.error } }));
    } catch {
      setDiffs((d) => ({ ...d, [path]: { open: true, loading: false, text: "", error: "Couldn't load the changes." } }));
    }
  };

  const undo = async (undoPaths, force = false) => {
    setUndoing(true);
    setUndoNote(null);
    try {
      const res = await aiFixUndo(jobId, userId, userName, undoPaths, force);
      if (res.error) { setUndoNote({ ok: false, text: res.error }); return; }
      const edited = (res.conflicts || []).filter((c) => c.reason === "edited_since");
      const other = (res.conflicts || []).filter((c) => c.reason !== "edited_since");
      if (edited.length) setConflict({ paths: edited.map((c) => c.path) });
      else setConflict(null);
      const bits = [];
      const kind = (p) => files.find((f) => f.path === p)?.status;
      const nFixed = (res.restored || []).filter((p) => kind(p) === "fixed").length;
      const nClosed = (res.restored || []).filter((p) => kind(p) === "unchanged").length;
      if (nFixed) bits.push(`Restored ${plural(nFixed, "file")} to the original code.`);
      if (nClosed) bits.push(`Re-opened the bugs in ${plural(nClosed, "file")}.`);
      if (other.length) bits.push(`${plural(other.length, "file")} couldn't be restored (${other[0].reason}).`);
      if (bits.length) setUndoNote({ ok: !!res.restored?.length, text: bits.join(" ") });
      const fresh = await aiFixJob(jobId, userId);
      if (!fresh.error) { setJob(fresh); setDiffs({}); }
      if (res.restored?.length) onFinishedRef.current?.(fresh.error ? job : fresh);
    } catch {
      setUndoNote({ ok: false, text: "Couldn't reach the server. Please try again." });
    } finally {
      setUndoing(false);
    }
  };

  const goUpgrade = () => { onClose(); navigate("/bug-plus", { state: { reason: "ai_fixer" } }); };

  const showLast = () => { setJob(lastJob); setPhase("done"); setDiffs({}); setUndoNote(null); };

  /* ── derived ─────────────────────────────────────────────────────────── */
  const files = useMemo(() => job?.files || [], [job]);
  const doneCount = files.filter((f) => f.status !== "queued" && f.status !== "fixing").length;
  const pct = files.length ? Math.round((doneCount / files.length) * 100) : 6;
  const fixedActive = files.filter((f) => f.status === "fixed" && !f.undone);
  // flagged by ML but the AI read the whole file and found nothing real: those bugs were closed
  const closedActive = files.filter((f) => f.status === "unchanged" && f.resolved_bugs > 0 && !f.undone);
  const undoable = fixedActive.length + closedActive.length;
  const totals = useMemo(() => {
    const t = { fixed: 0, unchanged: 0, skipped: 0, failed: 0 };
    files.forEach((f) => { if (t[f.status] !== undefined) t[f.status] += 1; });
    return t;
  }, [files]);

  if (!open) return null;

  const targets = plan?.targets || [];
  const visibleTargets = showAllTargets ? targets : targets.slice(0, 6);
  const dailyLeft = status ? Math.max(0, (status.daily_limit || 0) - (status.daily_used || 0)) : null;

  const subtitle = [scopeLabel, filename].filter(Boolean).join(" · ");

  const body = (() => {
    if (phase === "loading") {
      return (
        <div className="af-center" role="status">
          <span className="af-spin big" aria-hidden="true" />
          <p>Checking your file…</p>
        </div>
      );
    }

    if (phase === "locked") {
      return (
        <div className="af-center">
          <div className="af-hero locked"><FaCrown aria-hidden="true" /></div>
          <h3>AI Bug Fixer is a Bug Plus feature</h3>
          <p className="af-muted">Let Claude read your code, fix the real bugs and save the corrected files — with a before/after view and one-click undo.</p>
          <ul className="af-points">
            <li><FaBolt aria-hidden="true" /> Fix one file, a whole folder, a ZIP or just the files you pick</li>
            <li><FaShieldAlt aria-hidden="true" /> Your original code is always backed up — undo anytime</li>
            <li><FaCodeBranch aria-hidden="true" /> See exactly which lines changed</li>
          </ul>
        </div>
      );
    }

    if (phase === "unavailable") {
      return (
        <div className="af-center">
          <div className="af-hero warn"><FaExclamationTriangle aria-hidden="true" /></div>
          <h3>AI Bug Fixer isn't switched on yet</h3>
          <p className="af-muted">{message || "The AI service isn't configured on the server yet."} Please try again later.</p>
        </div>
      );
    }

    if (phase === "error") {
      return (
        <div className="af-center">
          <div className="af-hero warn"><FaExclamationTriangle aria-hidden="true" /></div>
          <h3>Something went wrong</h3>
          <p className="af-muted">{message || "Please try again."}</p>
        </div>
      );
    }

    if (phase === "plan") {
      return (
        <>
          <div className="af-intro">
            <FaInfoCircle aria-hidden="true" />
            <p>
              Claude will review {targets.length ? <strong>{plural(targets.length, "file")}</strong> : "your files"} and fix real bugs only —
              no refactoring. Every change is backed up and can be undone. If a flagged file turns out to be clean, its ML flag is closed for you.
            </p>
          </div>

          {lastJob && (
            <button type="button" className="af-last" onClick={showLast}>
              <FaUndo aria-hidden="true" />
              <span>Last run: {plural(lastJob.files.filter((f) => !f.undone && (f.status === "fixed" || (f.status === "unchanged" && f.resolved_bugs > 0))).length, "file")} updated — view results or undo</span>
              <FaChevronRight aria-hidden="true" />
            </button>
          )}

          {message && <div className="af-alert err" role="alert">{message}</div>}

          {targets.length === 0 ? (
            <div className="af-empty">
              <FaCheck aria-hidden="true" />
              <div>
                <strong>Nothing to send</strong>
                <p>
                  {dailyLeft === 0
                    ? "You've used today's AI Bug Fixer allowance. It resets tomorrow."
                    : "The ML model didn't flag any fixable source files here. Open the file structure and tick the files you want reviewed anyway."}
                </p>
              </div>
            </div>
          ) : (
            <ul className="af-list" aria-label="Files that will be fixed">
              {visibleTargets.map((t) => {
                const sev = topSeverity(t.bugs);
                return (
                  <li key={t.path} className="af-item">
                    <span className="af-ext" aria-hidden="true">{(t.name.split(".").pop() || "").slice(0, 4).toUpperCase()}</span>
                    <div className="af-item-main">
                      <strong title={t.path}>{t.name}</strong>
                      {t.path !== t.name && <span className="af-path">{t.path}</span>}
                    </div>
                    {t.bug_count > 0 ? (
                      <span className={`af-tag sev-${(sev || "Medium").toLowerCase()}`}>{plural(t.bug_count, "bug")}{sev ? ` · ${sev}` : ""}</span>
                    ) : (
                      <span className="af-tag">You picked it</span>
                    )}
                  </li>
                );
              })}
              {targets.length > 6 && (
                <li>
                  <button type="button" className="af-linkbtn" onClick={() => setShowAllTargets((v) => !v)}>
                    {showAllTargets ? "Show fewer" : `Show ${targets.length - 6} more files`}
                  </button>
                </li>
              )}
            </ul>
          )}

          {plan?.skipped?.length > 0 && (
            <div className="af-skipped">
              <button type="button" className="af-linkbtn" onClick={() => setShowSkipped((v) => !v)} aria-expanded={showSkipped}>
                {showSkipped ? <FaChevronDown aria-hidden="true" /> : <FaChevronRight aria-hidden="true" />}
                {plural(plan.skipped.length, "file")} won't be sent
              </button>
              {showSkipped && (
                <ul className="af-skiplist">
                  {plan.skipped.slice(0, 40).map((s) => (
                    <li key={s.path}><span>{s.name}</span><em>{s.reason}</em></li>
                  ))}
                  {plan.skipped.length > 40 && <li><em>…and {plan.skipped.length - 40} more</em></li>}
                </ul>
              )}
            </div>
          )}

          <p className="af-fine">
            <FaBolt aria-hidden="true" /> Saves credits: only flagged or selected files are sent, repeats of unchanged code are free
            {dailyLeft !== null && <> · {plural(dailyLeft, "file")} left in today's allowance</>}.
          </p>
        </>
      );
    }

    /* running + done share the file list */
    return (
      <>
        {phase === "running" ? (
          <div className="af-progress" role="status" aria-live="polite">
            <div className="af-progress-top">
              <strong>{files.length ? `Fixing ${plural(files.length, "file")}…` : "Starting…"}</strong>
              <span>{files.length ? `${doneCount} / ${files.length}` : ""}</span>
            </div>
            <div className="af-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
            <p className="af-fine">You can close this window — the fix keeps running and you'll get a notification when it's done.</p>
          </div>
        ) : (
          <div className="af-summary">
            <div className={`af-sum fixed${totals.fixed ? "" : " zero"}`}><strong>{totals.fixed}</strong><span>Fixed</span></div>
            <div className="af-sum"><strong>{totals.unchanged}</strong><span>No bugs found</span></div>
            <div className="af-sum"><strong>{totals.skipped}</strong><span>Skipped</span></div>
            <div className={`af-sum failed${totals.failed ? "" : " zero"}`}><strong>{totals.failed}</strong><span>Failed</span></div>
          </div>
        )}

        {undoNote && <div className={`af-alert ${undoNote.ok ? "ok" : "err"}`} role="status">{undoNote.text}</div>}

        {conflict && (
          <div className="af-alert warn" role="alert">
            <p><strong>{plural(conflict.paths.length, "file")} edited after the fix.</strong> Undoing now would discard those later edits.</p>
            <div className="af-alert-actions">
              <button type="button" className="af-ghost" onClick={() => setConflict(null)}>Keep my edits</button>
              <button type="button" className="af-danger" disabled={undoing} onClick={() => undo(conflict.paths, true)}>Undo anyway</button>
            </div>
          </div>
        )}

        <ul className="af-list" aria-label="Results">
          {files.map((f) => {
            const meta = STATUS_META[f.status] || STATUS_META.queued;
            const d = diffs[f.path];
            return (
              <li key={f.path} className={`af-result ${f.status}${f.undone ? " undone" : ""}`}>
                <div className="af-result-row">
                  <span className={`af-state ${f.status}`} title={meta.label}>{meta.icon}</span>
                  <div className="af-item-main">
                    <strong title={f.path}>{f.name}</strong>
                    <span className="af-status-text">
                      {f.undone ? (f.status === "fixed" ? "Restored to original" : "Bugs re-opened") : meta.label}
                      {f.status === "fixed" && !f.undone && f.lines_changed ? ` · ${plural(f.lines_changed, "line")} changed` : ""}
                      {f.from_cache && f.status !== "failed" ? " · reused earlier result" : ""}
                    </span>
                  </div>
                  {f.status === "unchanged" && f.resolved_bugs > 0 && !f.undone && (
                    <div className="af-row-actions">
                      <button type="button" className="af-mini" disabled={undoing || phase === "running"} onClick={() => undo([f.path])}>
                        <FaUndo aria-hidden="true" /> Re-open
                      </button>
                    </div>
                  )}
                  {f.status === "fixed" && !f.undone && (
                    <div className="af-row-actions">
                      <button type="button" className="af-mini" onClick={() => toggleDiff(f.path)} aria-expanded={!!d?.open}>
                        {d?.open ? "Hide changes" : "View changes"}
                      </button>
                      <button type="button" className="af-mini" disabled={undoing || phase === "running"} onClick={() => undo([f.path])}>
                        <FaUndo aria-hidden="true" /> Undo
                      </button>
                    </div>
                  )}
                </div>
                {(f.summary && f.status !== "failed" && !f.undone) && <p className="af-summary-text">{f.summary}</p>}
                {f.status === "unchanged" && f.resolved_bugs > 0 && !f.undone && (
                  <p className="af-note">
                    <FaCheck aria-hidden="true" /> The AI read the whole file and found no real defect, so the {plural(f.resolved_bugs, "ML flag")} {f.resolved_bugs === 1 ? "was" : "were"} closed. Bug Reports, the Code Viewer and the file tree are updated.
                  </p>
                )}
                {f.reason && (f.status === "failed" || f.status === "skipped") && <p className="af-reason">{f.reason}</p>}
                {f.warning && f.status === "fixed" && <p className="af-warning"><FaExclamationTriangle aria-hidden="true" /> {f.warning}</p>}
                {d?.open && (
                  d.loading ? <p className="af-fine">Loading changes…</p>
                    : d.error ? <p className="af-reason">{d.error}</p>
                      : <DiffView text={d.text} />
                )}
              </li>
            );
          })}
          {phase === "done" && job?.skipped?.length > 0 && (
            <li className="af-fine">{plural(job.skipped.length, "file")} weren't sent (unsupported type, too large or over the limit).</li>
          )}
        </ul>
      </>
    );
  })();

  const footer = (() => {
    if (phase === "locked") {
      return (
        <>
          <button type="button" className="af-ghost" onClick={onClose}>Maybe later</button>
          <button type="button" className="af-primary" onClick={goUpgrade}><FaCrown aria-hidden="true" /> Upgrade to Bug Plus</button>
        </>
      );
    }
    if (phase === "plan") {
      return (
        <>
          <button type="button" className="af-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="af-primary" disabled={!targets.length || starting} onClick={start}>
            {starting ? <><span className="af-spin" aria-hidden="true" /> Starting…</> : <><FaMagic aria-hidden="true" /> Fix {targets.length ? plural(targets.length, "file") : "files"} with AI</>}
          </button>
        </>
      );
    }
    if (phase === "running") {
      return <button type="button" className="af-ghost" onClick={onClose}>Close — keep running</button>;
    }
    if (phase === "done") {
      return (
        <>
          {undoable > 0 && (
            <button type="button" className="af-ghost" disabled={undoing} onClick={() => undo(null)}>
              <FaUndo aria-hidden="true" /> {undoable > 1 ? "Undo all" : fixedActive.length ? "Undo fix" : "Re-open bug"}
            </button>
          )}
          {fixedActive.length > 0 && (
            <>
              <a className="af-ghost as-link" href={getDownloadUrl(uploadId, paths && paths.length === 1 ? paths[0] : undefined)} target="_blank" rel="noreferrer">
                <FaDownload aria-hidden="true" /> Download fixed
              </a>
            </>
          )}
          <button type="button" className="af-primary" onClick={onClose}>Done</button>
        </>
      );
    }
    if (phase === "unavailable" || phase === "error") {
      return <button type="button" className="af-primary" onClick={onClose}>Close</button>;
    }
    return <button type="button" className="af-ghost" onClick={onClose}>Cancel</button>;
  })();

  const title = phase === "done" ? "AI Bug Fixer — results" : "AI Bug Fixer";

  return createPortal(
    <div className="af-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && phase !== "running") onClose(); }}>
      <div className="af-dialog" role="dialog" aria-modal="true" aria-labelledby="af-title" tabIndex={-1} ref={dialogRef}>
        <header className="af-head">
          <div className="af-badge"><FaMagic aria-hidden="true" /></div>
          <div className="af-head-text">
            <h2 id="af-title">{title}</h2>
            {subtitle && <p title={subtitle}>{subtitle}</p>}
          </div>
          <button type="button" className="af-x" onClick={onClose} aria-label="Close">
            <FaTimes aria-hidden="true" />
          </button>
        </header>
        <div className="af-body">{body}</div>
        <footer className="af-foot">
          {footer}
        </footer>
      </div>
    </div>,
    document.body
  );
}
