import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
// reports.css is also relied on by the History page's table rules — keep it; the new look lives in reportsx.css
import "./reports.css";
import "./reportsx.css";
import {
  FaBug, FaExclamationTriangle, FaDownload, FaSearch, FaTimes, FaSyncAlt, FaFileCode, FaFileArchive,
  FaUser, FaLayerGroup, FaCheckCircle, FaRobot, FaLightbulb, FaInbox, FaMagic,
  FaHourglassHalf, FaExclamationCircle,
} from "react-icons/fa";
import { getReports, updateBugStatus, reanalyzeUpload } from "../api";
import { onBugsChanged } from "../socket";

const SEVERITIES = ["Critical", "High", "Medium", "Low"];
const STATUSES = [
  { v: "Open", label: "Open" },
  { v: "In Progress", label: "In progress" },
  { v: "Reopened", label: "Reopened" },
  { v: "Fixed", label: "Fixed" },
  { v: "Close", label: "Closed" },
];
const RESOLVED = new Set(["Fixed", "Close"]);
const stKey = (s) => (s || "Open").toLowerCase().replace(/\s+/g, "-");
const baseName = (p = "") => String(p).split(/[\\/]/).pop();

// API timestamps are naive UTC (no "Z") — read them as UTC so local times are right.
const parseUtc = (s) => {
  if (!s) return null;
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmtWhen = (s) => {
  const d = parseUtc(s);
  return d ? d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
};

function Reports() {
  const navigate = useNavigate();
  const [search, setSearch]     = useState("");
  const [severity, setSeverity] = useState("All");
  const [status, setStatus]     = useState("All");
  const [bugs, setBugs]         = useState([]);
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading]   = useState(true);
  const [fixModal, setFixModal] = useState(null);
  const [groupByFile, setGroupByFile] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [notice, setNotice]     = useState(null); // { type: "error" | "ok", text }
  const noticeTimer = useRef(null);

  const userId = localStorage.getItem("user_id") || "demo_user";
  const userName = localStorage.getItem("user_name") || "You";

  const flash = useCallback((type, text, ms = 4000) => {
    clearTimeout(noticeTimer.current);
    setNotice({ type, text });
    noticeTimer.current = setTimeout(() => setNotice(null), ms);
  }, []);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  // Everything is fetched once and filtered in the browser, so the chips can show live counts
  // and switching a filter is instant (no reload flash).
  const fetchBugs = useCallback((silent) => {
    if (!silent) setLoading(true);
    getReports(userId, {})
      .then((res) => {
        if (!res.error) { setBugs(res.bugs || []); setAnalysis(res.analysis); }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [userId]);

  // Real-time refresh (e.g. a teammate or the AI Bug Fixer changes a bug's status).
  useEffect(() => {
    fetchBugs(false);
    const id = setInterval(() => { if (!document.hidden) fetchBugs(true); }, 6000);
    const off = onBugsChanged(() => fetchBugs(true));
    return () => { clearInterval(id); off(); };
  }, [fetchBugs]);

  const q = search.trim().toLowerCase();
  const matchesSearch = useCallback(
    (b) => !q || [b.type, b.file, b.bug_id, b.description].some((v) => String(v || "").toLowerCase().includes(q)),
    [q]
  );

  const filtered = useMemo(
    () => bugs.filter((b) => matchesSearch(b) && (severity === "All" || b.severity === severity) && (status === "All" || (b.status || "Open") === status)),
    [bugs, matchesSearch, severity, status]
  );

  // chip counts: what you'd get by clicking that chip, given the other active filters
  const sevCounts = useMemo(() => {
    const c = { All: 0, Critical: 0, High: 0, Medium: 0, Low: 0 };
    bugs.forEach((b) => {
      if (matchesSearch(b) && (status === "All" || (b.status || "Open") === status)) {
        c.All += 1;
        if (c[b.severity] !== undefined) c[b.severity] += 1;
      }
    });
    return c;
  }, [bugs, matchesSearch, status]);

  const statusCounts = useMemo(() => {
    const c = { All: 0 };
    STATUSES.forEach((s) => { c[s.v] = 0; });
    bugs.forEach((b) => {
      if (matchesSearch(b) && (severity === "All" || b.severity === severity)) {
        c.All += 1;
        const k = b.status || "Open";
        if (c[k] !== undefined) c[k] += 1;
      }
    });
    return c;
  }, [bugs, matchesSearch, severity]);

  // Detect if this is a ZIP analysis (multiple distinct files)
  const uniqueFiles = [...new Set(bugs.map((b) => b.file).filter(Boolean))];
  const isZipAnalysis = uniqueFiles.length > 1;
  const filtersActive = Boolean(q) || severity !== "All" || status !== "All";
  const clearFilters = () => { setSearch(""); setSeverity("All"); setStatus("All"); };

  const handleRerun = async () => {
    if (!analysis?.upload_id) {
      flash("error", "No upload to re-run yet — analyze a file first.", 3000);
      return;
    }
    setRerunning(true);
    setNotice(null);
    const res = await reanalyzeUpload(analysis.upload_id, userId, userName);
    setRerunning(false);
    if (res.error) {
      flash("error", res.error);
      return;
    }
    fetchBugs(false);
  };

  const handleStatusChange = async (bug, newStatus) => {
    const prev = bug.status;
    setBugs((list) => list.map((b) => (b._id === bug._id ? { ...b, status: newStatus } : b)));
    try {
      const res = await updateBugStatus(bug._id, newStatus);
      if (res && res.error) throw new Error(res.error);
    } catch {
      setBugs((list) => list.map((b) => (b._id === bug._id ? { ...b, status: prev } : b)));
      flash("error", "Couldn't update the status — please try again.");
    }
  };

  const totalBugs    = analysis?.total_bugs    ?? bugs.length;
  const criticalBugs = analysis?.critical_bugs ?? bugs.filter((b) => b.severity === "Critical").length;
  // "Resolved" = Fixed or Closed (the AI Bug Fixer closes ML flags it finds to be false positives)
  const fixedCount   = bugs.filter((b) => RESOLVED.has(b.status)).length;
  const openCount    = bugs.length - fixedCount;
  // A completed analysis that found zero bugs is fully done, not "0% resolved" —
  // only show a not-yet-started ring when there are actual open bugs.
  const fixedPct     = totalBugs ? Math.round((fixedCount / totalBugs) * 100) : (analysis ? 100 : 0);
  const overallStatusLabel = !analysis
    ? "No analysis"
    : totalBugs === 0
    ? "Completed"
    : fixedPct === 100
    ? "Completed"
    : fixedPct > 0
    ? "In progress"
    : "Pending";
  const R = 26;
  const circumference = 2 * Math.PI * R;

  // ── PDF Download ─────────────────────────────────────────────────────────────
  const downloadPDF = async () => {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const hasClaudeData = filtered.some((b) => b.claude_enhanced);

    const sevColor = (s) =>
      s === "Critical" ? [220,38,38] : s === "High" ? [234,88,12] :
      s === "Medium"   ? [22,103,168] : [22,163,74];

    const addFooters = () => {
      const total = doc.internal.getNumberOfPages();
      for (let p = 1; p <= total; p++) {
        doc.setPage(p);
        doc.setFontSize(7); doc.setTextColor(150);
        doc.text(
          `Page ${p} of ${total}  •  AI Bug Detector Report${hasClaudeData ? "  •  Claude AI Enhanced" : ""}`,
          pageW / 2, pageH - 5, { align: "center" }
        );
      }
    };

    // ── Header bar ───────────────────────────────────────────────────────────
    doc.setFillColor(22, 103, 168);
    doc.rect(0, 0, pageW, 18, "F");
    if (hasClaudeData) {
      doc.setFillColor(124, 58, 237);
      doc.rect(pageW - 60, 0, 60, 18, "F");
    }
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14); doc.setFont("helvetica", "bold");
    doc.text("AI Bug Detector — Bug Report", 14, 12);
    doc.setFontSize(8); doc.setFont("helvetica", "normal");
    if (hasClaudeData) {
      doc.text("Claude AI Enhanced", pageW - 56, 8);
      doc.setFontSize(7);
      doc.text("ML + Claude analysis", pageW - 56, 14);
    }
    doc.setFontSize(8);
    doc.text(`Generated: ${new Date().toLocaleString()}`, hasClaudeData ? pageW - 65 : pageW - 14, 12,
      { align: "right" });

    // ── Meta info ────────────────────────────────────────────────────────────
    doc.setTextColor(30, 30, 30); doc.setFontSize(9);
    let y = 24;
    doc.text(`File: ${analysis?.filename || "—"}`, 14, y);
    doc.text(`Analysis ID: ${analysis?.analysis_id || "—"}`, 100, y);
    doc.text(`Total: ${totalBugs}  Critical: ${criticalBugs}  Resolved: ${fixedCount} (${fixedPct}%)`, 210, y);
    y += 4;
    doc.text(`Status: ${analysis?.status || "—"}    Started: ${analysis?.start_time ? new Date(analysis.start_time).toLocaleString() : "—"}`, 14, y);
    y += 6;

    // ── Severity summary boxes ────────────────────────────────────────────────
    const severityCounts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    filtered.forEach((b) => { if (b.severity in severityCounts) severityCounts[b.severity]++; });
    let bx = 14;
    Object.entries(severityCounts).forEach(([sev, cnt]) => {
      const c = sevColor(sev);
      doc.setFillColor(...c);
      doc.roundedRect(bx, y, 42, 11, 2, 2, "F");
      doc.setTextColor(255, 255, 255); doc.setFontSize(8); doc.setFont("helvetica", "bold");
      doc.text(`${sev}: ${cnt}`, bx + 4, y + 7.5);
      bx += 46;
    });
    y += 17;
    doc.setTextColor(30, 30, 30); doc.setFont("helvetica", "normal");

    // ── Helper: draw one ML+Claude table for a list of bugs ──────────────────
    const drawBugTable = (bugList, startY, showFile = true) => {
      // ML columns always shown
      const mlHead = showFile
        ? ["Bug ID", "Type", "Sev", "File", "Line", "Description", "ML Reason", "ML Fix", "Status"]
        : ["Bug ID", "Type", "Sev", "Line", "Description", "ML Reason", "ML Fix", "Status"];

      const mlBody = bugList.map((b) => showFile
        ? [b.bug_id||"", b.type||"", b.severity||"", b.file||"", b.line_number||"",
           b.description||"", b.ai_reason||"", b.suggested_fix||"", b.status||""]
        : [b.bug_id||"", b.type||"", b.severity||"", b.line_number||"",
           b.description||"", b.ai_reason||"", b.suggested_fix||"", b.status||""]
      );

      const sevIdx = 2;
      autoTable(doc, {
        startY,
        head: [mlHead],
        body: mlBody,
        styles: { fontSize: 7, cellPadding: 2, overflow: "linebreak" },
        headStyles: { fillColor: [22, 103, 168], textColor: 255, fontStyle: "bold", fontSize: 7 },
        columnStyles: showFile
          ? { 0:{cellWidth:16}, 1:{cellWidth:16}, 2:{cellWidth:16}, 3:{cellWidth:26},
              4:{cellWidth:9},  5:{cellWidth:36}, 6:{cellWidth:44}, 7:{cellWidth:48}, 8:{cellWidth:18} }
          : { 0:{cellWidth:16}, 1:{cellWidth:16}, 2:{cellWidth:16}, 3:{cellWidth:9},
              4:{cellWidth:38}, 5:{cellWidth:48}, 6:{cellWidth:54}, 7:{cellWidth:18} },
        didParseCell: (data) => {
          if (data.row.section === "body" && data.column.index === sevIdx) {
            data.cell.styles.fillColor = sevColor(data.cell.raw);
            data.cell.styles.textColor = [255,255,255];
            data.cell.styles.fontStyle = "bold";
          }
        },
        margin: { left: 14, right: 14 },
      });
      let ty = doc.lastAutoTable.finalY + 4;

      // Claude section — only bugs that have claude_enhanced
      const claudeBugs = bugList.filter((b) => b.claude_enhanced);
      if (claudeBugs.length) {
        // Claude section banner
        doc.setFillColor(124, 58, 237);
        doc.roundedRect(14, ty, pageW - 28, 7, 1.5, 1.5, "F");
        doc.setTextColor(255, 255, 255); doc.setFontSize(8); doc.setFont("helvetica", "bold");
        doc.text(`🤖  Claude AI Enhanced Analysis  (${claudeBugs.length} bug${claudeBugs.length > 1 ? "s" : ""})`, 18, ty + 5);
        ty += 9;
        doc.setTextColor(30,30,30); doc.setFont("helvetica", "normal");

        autoTable(doc, {
          startY: ty,
          head: [["Bug ID", "Sev", "Claude Explanation", "Claude Technical Reasoning", "Corrected Code", "Why This Fix Works"]],
          body: claudeBugs.map((b) => [
            b.bug_id||"", b.severity||"",
            b.claude_description||"",
            b.claude_reason||"",
            b.claude_corrected_code||"",
            b.claude_fix_explanation||"",
          ]),
          styles: { fontSize: 7, cellPadding: 2, overflow: "linebreak" },
          headStyles: { fillColor: [124, 58, 237], textColor: 255, fontStyle: "bold", fontSize: 7 },
          columnStyles: {
            0: { cellWidth: 16 }, 1: { cellWidth: 14 },
            2: { cellWidth: 52 }, 3: { cellWidth: 55 },
            4: { cellWidth: 55 }, 5: { cellWidth: 48 },
          },
          didParseCell: (data) => {
            if (data.row.section === "body" && data.column.index === 1) {
              data.cell.styles.fillColor = sevColor(data.cell.raw);
              data.cell.styles.textColor = [255,255,255];
              data.cell.styles.fontStyle = "bold";
            }
            if (data.row.section === "body" && data.column.index === 4) {
              data.cell.styles.fontFamily = "courier";
              data.cell.styles.fontSize = 6.5;
              data.cell.styles.fillColor = [30, 30, 46];
              data.cell.styles.textColor = [196, 181, 253];
            }
          },
          margin: { left: 14, right: 14 },
        });
        ty = doc.lastAutoTable.finalY + 8;
      }

      return ty;
    };

    // ── Render: ZIP grouped or single ────────────────────────────────────────
    if (isZipAnalysis) {
      uniqueFiles.forEach((fname) => {
        const fileBugs = filtered.filter((b) => b.file === fname);
        if (!fileBugs.length) return;

        doc.setFillColor(240, 249, 255);
        doc.rect(14, y - 1, pageW - 28, 7, "F");
        doc.setFontSize(9); doc.setFont("helvetica", "bold");
        doc.setTextColor(22, 103, 168);
        doc.text(`  ${fname}   (${fileBugs.length} bug${fileBugs.length > 1 ? "s" : ""})`, 16, y + 4);
        doc.setTextColor(30, 30, 30); doc.setFont("helvetica", "normal");
        y += 9;
        y = drawBugTable(fileBugs, y, false);
      });
    } else {
      y = drawBugTable(filtered, y, true);
    }

    addFooters();
    doc.save(`bug-report-${analysis?.filename || "analysis"}-${new Date().toISOString().slice(0,10)}.pdf`);
  };

  const closeModal = useCallback(() => setFixModal(null), []);

  const renderList = (list) => (
    <ul className="rp-list">
      {list.map((bug) => (
        <BugRow key={bug._id} bug={bug} onStatus={handleStatusChange} onView={setFixModal} />
      ))}
    </ul>
  );

  const isZipFile = /\.zip$/i.test(analysis?.filename || "");

  return (
    <Sidebar>
      <div className="rp">

        {/* ── PAGE HEADER ─────────────────────────────────── */}
        <header className="rp-top rp-rise">
          <div className="rp-top-text">
            <h1>Bug reports</h1>
            <p>
              {analysis?.filename
                ? <>Showing results for <strong>{analysis.filename}</strong></>
                : "No analysis yet — upload a file to get started."}
            </p>
          </div>
          <div className="rp-actions">
            <button type="button" className="rp-btn rp-btn-outline" onClick={handleRerun} disabled={rerunning}>
              <FaSyncAlt className={rerunning ? "is-spin" : ""} aria-hidden="true" />
              {rerunning ? "Re-running…" : "Re-run analysis"}
            </button>
            <button type="button" className="rp-btn rp-btn-solid" onClick={downloadPDF} disabled={!analysis}>
              <FaDownload aria-hidden="true" /> Download PDF
            </button>
          </div>
        </header>

        {notice && (
          <div className={`rp-notice ${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
            <FaExclamationTriangle aria-hidden="true" />
            <span>{notice.text}</span>
            <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}><FaTimes /></button>
          </div>
        )}

        {/* ── SUMMARY ─────────────────────────────────────── */}
        <section className="rp-summary rp-rise" style={{ "--i": 1 }} aria-label="Analysis summary">
          <div className="rp-file">
            <span className="rp-file-icon" aria-hidden="true">{isZipFile ? <FaFileArchive /> : <FaFileCode />}</span>
            <div className="rp-file-main">
              <h2 title={analysis?.filename || ""}>{analysis?.filename || "No file analyzed yet"}</h2>
              <p>
                Analysis {analysis?.analysis_id ? `#${String(analysis.analysis_id).slice(-8)}` : "—"}
                {" · "}Started {analysis?.start_time ? fmtWhen(analysis.start_time) : "—"}
              </p>
            </div>
            {analysis?.status && <span className="rp-pill">{analysis.status}</span>}
          </div>

          <div className="rp-tile t-blue">
            <span className="rp-tile-icon" aria-hidden="true"><FaBug /></span>
            <span className="rp-tile-label">Total bugs</span>
            <strong>{loading ? "–" : totalBugs}</strong>
          </div>
          <div className="rp-tile t-orange">
            <span className="rp-tile-icon" aria-hidden="true"><FaHourglassHalf /></span>
            <span className="rp-tile-label">Still open</span>
            <strong>{loading ? "–" : openCount}</strong>
          </div>
          <div className="rp-tile t-red">
            <span className="rp-tile-icon" aria-hidden="true"><FaExclamationTriangle /></span>
            <span className="rp-tile-label">Critical</span>
            <strong>{loading ? "–" : criticalBugs}</strong>
          </div>
          <div className="rp-tile t-green rp-ring-tile">
            <div className="rp-ring" role="img" aria-label={`${fixedPct}% of bugs resolved`}>
              <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
                <circle className="rp-ring-track" cx="32" cy="32" r={R} fill="none" strokeWidth="6" />
                <circle
                  className="rp-ring-bar" cx="32" cy="32" r={R} fill="none" strokeWidth="6" strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference - (circumference * fixedPct) / 100}
                  transform="rotate(-90 32 32)"
                />
              </svg>
              <span>{fixedPct}%</span>
            </div>
            <div className="rp-ring-text">
              <span className="rp-tile-label">Resolved</span>
              <strong>{overallStatusLabel}</strong>
            </div>
          </div>
        </section>

        {/* ── FILTERS ─────────────────────────────────────── */}
        <section className="rp-toolbar rp-rise" style={{ "--i": 2 }} aria-label="Filters">
          <label className="rp-search">
            <FaSearch aria-hidden="true" />
            <input
              type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by bug ID, type, file or text" aria-label="Search bugs"
            />
            {search && (
              <button type="button" className="rp-search-x" aria-label="Clear search" onClick={() => setSearch("")}>
                <FaTimes aria-hidden="true" />
              </button>
            )}
          </label>

          <div className="rp-filter-groups">
            <div className="rp-fgroup">
              <div className="rp-group-label" id="rp-sev-label">Severity</div>
              <div className="rp-seg" role="group" aria-labelledby="rp-sev-label">
                {["All", ...SEVERITIES].map((s) => (
                  <button
                    key={s} type="button" aria-pressed={severity === s}
                    className={`rp-segbtn sevbtn-${s.toLowerCase()}${severity === s ? " on" : ""}`}
                    onClick={() => setSeverity(s)}
                  >
                    {s !== "All" && <i aria-hidden="true" />}{s}<span>{sevCounts[s]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rp-fgroup">
              <div className="rp-group-label" id="rp-st-label">Status</div>
              <div className="rp-seg" role="group" aria-labelledby="rp-st-label">
                {[{ v: "All", label: "All" }, ...STATUSES].map((s) => (
                  <button
                    key={s.v} type="button" aria-pressed={status === s.v}
                    className={`rp-segbtn${status === s.v ? " on" : ""}`}
                    onClick={() => setStatus(s.v)}
                  >
                    {s.label}<span>{statusCounts[s.v]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rp-tools-right">
            {isZipAnalysis && (
              <label className="rp-switch">
                <input type="checkbox" checked={groupByFile} onChange={(e) => setGroupByFile(e.target.checked)} />
                <span className="rp-switch-ui" aria-hidden="true" />
                <FaLayerGroup aria-hidden="true" /> Group by file
              </label>
            )}
            {filtersActive && (
              <button type="button" className="rp-link-btn" onClick={clearFilters}>
                <FaTimes aria-hidden="true" /> Clear filters
              </button>
            )}
          </div>
        </section>

        {/* ── RESULTS ─────────────────────────────────────── */}
        <section className="rp-results rp-rise" style={{ "--i": 3 }} aria-label="Bug list" aria-busy={loading}>
          {!loading && bugs.length > 0 && (
            <p className="rp-count" aria-live="polite">
              Showing <strong>{filtered.length}</strong> of <strong>{bugs.length}</strong> bug{bugs.length === 1 ? "" : "s"}
            </p>
          )}

          {loading ? (
            <ul className="rp-list" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <li key={i}><div className="rp-skel-row"><span className="rp-skel" /><span className="rp-skel" /><span className="rp-skel" /></div></li>
              ))}
            </ul>
          ) : bugs.length === 0 ? (
            <div className="rp-empty">
              <span className="rp-empty-icon" aria-hidden="true">{analysis ? <FaCheckCircle /> : <FaInbox />}</span>
              <strong>{analysis ? "No bugs found — this analysis is clean" : "No analysis found"}</strong>
              <p>{analysis ? "Nothing was flagged in the latest analysis. Re-run it after you change your code." : "Upload a file and its detected bugs will show up here."}</p>
              {!analysis && (
                <button type="button" className="rp-btn rp-btn-solid" onClick={() => navigate("/upload")}>Upload a file</button>
              )}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rp-empty">
              <span className="rp-empty-icon" aria-hidden="true"><FaSearch /></span>
              <strong>No bugs match your filters</strong>
              <p>Try a different search term or clear the filters to see everything.</p>
              <button type="button" className="rp-btn rp-btn-outline" onClick={clearFilters}>Clear filters</button>
            </div>
          ) : (
            <>
              <div className="rp-cols" aria-hidden="true">
                <span>Bug</span><span>Severity</span><span>Location</span><span>Issue</span>
                <span>Owner</span><span>Status</span><span>Confidence</span><span />
              </div>
              {isZipAnalysis && groupByFile
                ? uniqueFiles.map((fname) => {
                    const fileBugs = filtered.filter((b) => b.file === fname);
                    if (!fileBugs.length) return null;
                    const crit = fileBugs.filter((b) => b.severity === "Critical").length;
                    return (
                      <section key={fname} className="rp-filegroup" aria-label={`Bugs in ${fname}`}>
                        <header className="rp-filegroup-head">
                          <FaFileCode aria-hidden="true" />
                          <span title={fname}>{fname}</span>
                          <em>{fileBugs.length} bug{fileBugs.length === 1 ? "" : "s"} · {crit} critical</em>
                        </header>
                        {renderList(fileBugs)}
                      </section>
                    );
                  })
                : renderList(filtered)}
            </>
          )}
        </section>

      </div>

      {fixModal && <BugDetail bug={fixModal} onClose={closeModal} />}
    </Sidebar>
  );
}

/* ───────────────────────── one bug ───────────────────────── */

function BugRow({ bug, onStatus, onView }) {
  const sev = bug.severity || "Medium";
  const st = bug.status || "Open";
  const conf = Math.round((bug.defect_probability || 0) * 100);
  const typeConf = Math.round((bug.type_confidence || 0) * 100);
  return (
    <li>
      <article className={`rp-bug rpsev-${sev.toLowerCase()}`}>
        <div className="rp-c rp-b-id">
          <span className="rp-id" title={`AI confidence: ${conf}%`}>{bug.bug_id}</span>
          <span className="rp-type">{bug.type}</span>
        </div>
        <div className="rp-c rp-b-sev">
          <span className="rp-chip"><i aria-hidden="true" />{sev}</span>
        </div>
        <div className="rp-c rp-b-loc" title={`${bug.file}${bug.line_number ? `:${bug.line_number}` : ""}`}>
          <FaFileCode aria-hidden="true" />
          <span className="rp-loc-file">{baseName(bug.file)}</span>
          {bug.line_number ? <span className="rp-loc-line">:{bug.line_number}</span> : null}
        </div>
        <div className="rp-c rp-b-desc">
          <p className="rp-desc" title={bug.description}>{bug.description}</p>
          {bug.ai_reason && <p className="rp-reason" title={bug.ai_reason}>{bug.ai_reason}</p>}
        </div>
        <div className="rp-c rp-b-who" title="Assigned to">
          <FaUser aria-hidden="true" /><span>{bug.assigned_to}</span>
        </div>
        <div className="rp-c rp-b-status">
          <select
            className="rp-status" data-status={stKey(st)} value={st}
            aria-label={`Status of ${bug.bug_id}`}
            onChange={(e) => onStatus(bug, e.target.value)}
          >
            {STATUSES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
          </select>
        </div>
        <div className="rp-c rp-b-conf" title={`Defect probability ${conf}% · type confidence ${typeConf}%`}>
          <span className="rp-meter" aria-hidden="true"><span style={{ width: `${conf}%` }} /></span>
          <span className="rp-conf-val">{conf}%</span>
        </div>
        <div className="rp-c rp-b-act">
          <button type="button" className="rp-btn rp-btn-soft" onClick={() => onView(bug)}>
            View fix
          </button>
        </div>
      </article>
    </li>
  );
}

/* ───────────────────────── detail dialog ───────────────────────── */

function Note({ tone, icon, title, children }) {
  return (
    <div className={`rp-sec tone-${tone}`}>
      <h3>{icon}{title}</h3>
      <div className="rp-note">{children}</div>
    </div>
  );
}

function Code({ tone, label, children }) {
  return (
    <div className={`rp-code tone-${tone}`}>
      <div className="rp-code-label">{label}</div>
      <pre>{children}</pre>
    </div>
  );
}

function BugDetail({ bug, onClose }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // dialog behaviour: Esc closes, Tab stays inside, page behind doesn't scroll, focus returns on close
  useEffect(() => {
    const opener = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (closeRef.current) closeRef.current.focus();

    const onKey = (e) => {
      if (e.key === "Escape") { onCloseRef.current(); return; }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = dialogRef.current.querySelectorAll('button, [href], select, input, textarea, [tabindex]:not([tabindex="-1"])');
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (opener && opener.focus) opener.focus();
    };
  }, []);

  const sev = bug.severity || "Medium";
  const conf = ((bug.defect_probability || 0) * 100).toFixed(1);

  return (
    <div className="rp-overlay" onClick={onClose}>
      <div
        className={`rp-dialog rpsev-${sev.toLowerCase()}`} role="dialog" aria-modal="true"
        aria-labelledby="rp-dialog-title" ref={dialogRef} onClick={(e) => e.stopPropagation()}
      >
        <header className="rp-dialog-head">
          <div>
            <div className="rp-dialog-eyebrow">
              <span>{bug.bug_id}</span>
              <span className="rp-chip"><i aria-hidden="true" />{sev}</span>
              <span>{bug.type} bug</span>
            </div>
            <h2 id="rp-dialog-title">Bug detail &amp; suggested fix</h2>
          </div>
          <button type="button" className="rp-close" ref={closeRef} onClick={onClose} aria-label="Close bug details">
            <FaTimes aria-hidden="true" />
          </button>
        </header>

        <div className="rp-dialog-body">
          <dl className="rp-meta">
            <div><dt>File</dt><dd title={bug.file}>{bug.file}</dd></div>
            <div><dt>Line</dt><dd>{bug.line_number || "—"}</dd></div>
            <div><dt>Assigned to</dt><dd>{bug.assigned_to}</dd></div>
            <div><dt>AI confidence</dt><dd>{conf}%</dd></div>
          </dl>

          <Note tone="warn" icon={<FaExclamationCircle aria-hidden="true" />} title="What is the bug?">{bug.description}</Note>

          {bug.code_snippet && (
            <Code tone="bad" label={`${bug.file} · line ${bug.line_number}`}>{bug.code_snippet}</Code>
          )}

          <Note tone="danger" icon={<FaRobot aria-hidden="true" />} title="Why did the AI flag this?">{bug.ai_reason}</Note>
          <Note tone="ok" icon={<FaCheckCircle aria-hidden="true" />} title="How to fix it">{bug.suggested_fix}</Note>

          {bug.code_snippet && !bug.claude_enhanced && (
            <Code tone="good" label="Suggested refactored version">{generateCorrectCode(bug)}</Code>
          )}

          {bug.claude_enhanced && (
            <div className="rp-claude">
              <div className="rp-claude-head">
                <span aria-hidden="true"><FaMagic /></span>
                <div>
                  <strong>Claude AI enhanced analysis</strong>
                  <small>Deeper insight and corrected code from Claude</small>
                </div>
              </div>
              {bug.claude_description && (
                <Note tone="ai" icon={<FaSearch aria-hidden="true" />} title="Claude's bug explanation">{bug.claude_description}</Note>
              )}
              {bug.claude_reason && (
                <Note tone="ai" icon={<FaRobot aria-hidden="true" />} title="Claude's technical reasoning">{bug.claude_reason}</Note>
              )}
              {bug.claude_corrected_code && (
                <Code tone="ai" label="Claude-generated fix">{bug.claude_corrected_code}</Code>
              )}
              {bug.claude_fix_explanation && (
                <Note tone="ai" icon={<FaLightbulb aria-hidden="true" />} title="Why this fix works">{bug.claude_fix_explanation}</Note>
              )}
            </div>
          )}
        </div>

        <footer className="rp-dialog-foot">
          <button type="button" className="rp-btn rp-btn-solid" onClick={onClose}>Close</button>
        </footer>
      </div>
    </div>
  );
}

function generateCorrectCode(bug) {
  const line = bug.code_snippet || "";
  const type = (bug.type || "").toLowerCase();

  // Try to generate a meaningful suggestion based on bug type
  if (type === "crash") {
    if (line.includes("null") || line.includes("None")) {
      return `// Add null-check before this line:\nif (obj != null) {\n    ${line.trim()}\n}`;
    }
    return `try {\n    ${line.trim()}\n} catch (Exception e) {\n    // Handle or log the exception\n    logger.error("Error: " + e.getMessage());\n}`;
  }

  if (type === "performance") {
    if (line.includes("class ") || line.includes("def ") || line.includes("function")) {
      return `// Refactor: split into smaller, single-responsibility units\n// Instead of one large class/function, extract:\n//   - Core logic → separate module\n//   - Utilities  → helper class\n//   - Data access → repository layer\n\n${line.trim()}  // ← break this up`;
    }
    return `// Optimize: reduce coupling and complexity\n// Original:\n// ${line.trim()}\n\n// Refactored approach: extract logic into smaller methods`;
  }

  if (type === "logical") {
    return `// Refactor: reduce cyclomatic complexity\n// Original:\n// ${line.trim()}\n\n// Suggested: extract branches into named helper methods\n// e.g.:\n// if (isValidCondition()) { handleValidCase(); }\n// else { handleFallback(); }`;
  }

  if (type === "ui") {
    return `// Ensure proper state management and rendering:\n// ${line.trim()}\n\n// Check: state updates, event handlers, and component lifecycle`;
  }

  // Generic fallback
  return `// Review and refactor the flagged line:\n// ${line.trim()}\n\n// Apply the suggested fix described above.`;
}

export default Reports;
