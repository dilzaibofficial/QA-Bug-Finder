import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  FaCopy, FaFileCode, FaExclamationTriangle, FaDownload, FaCode,
  FaPen, FaSave, FaTimes, FaHistory, FaCheckCircle,
} from "react-icons/fa";

import Sidebar from "./Sidebar";
import Avatar from "./Avatar";
import VerifiedBadge from "./VerifiedBadge";
import AIFixPanel, { AIFixButton } from "./AIFixPanel";
import { getFileContent, getDownloadUrl, reanalyzeFile, getFileActivity } from "../api";
import { onBugsChanged } from "../socket";
import "./codeviewer.css";

function timeAgo(iso) {
  if (!iso) return "";
  const diffMs = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diffMs / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

function activityLabel(a) {
  if (a.action === "reanalyze_full") return "re-ran the full analysis";
  if (a.action === "ai_fix") return "fixed this file with the AI Bug Fixer";
  if (a.action === "ai_fix_undo") return "undid the AI fix on this file";
  const delta = a.bugs_after - a.bugs_before;
  if (a.bugs_before > 0 && a.bugs_after === 0) return "edited and fixed this file";
  if (delta < 0) return `edited this file — bugs dropped ${a.bugs_before} → ${a.bugs_after}`;
  if (delta > 0) return `edited this file — bugs went ${a.bugs_before} → ${a.bugs_after}`;
  return "edited this file and re-analyzed it";
}

// A bug is "resolved" once it was fixed (by hand or by the AI) or closed (e.g. the AI reviewed the
// whole file and found no real defect). Only unresolved bugs count as problems in this file.
const isResolved = (b) => b.status === "Fixed" || b.status === "Close";

function resolutionLabel(b) {
  if (b.status === "Fixed") return b.fixed_by === "ai_fix" ? "Fixed by AI Bug Fixer" : "Fixed";
  if (b.resolution === "ai_no_issue") return "Closed — AI review found no real defect";
  return "Closed";
}

function CodeViewer() {
  const location = useLocation();
  const navigate = useNavigate();

  const file = location.state?.file;
  const userId = localStorage.getItem("user_id") || "demo_user";
  const userName = localStorage.getItem("user_name") || "You";

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [vscodeHint, setVscodeHint] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [editedContent, setEditedContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState(null);
  const [saveError, setSaveError] = useState("");

  const [aiOpen, setAiOpen] = useState(false);
  const [aiNote, setAiNote] = useState("");

  const [showHistory, setShowHistory] = useState(false);
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);

  const editRef = useRef(false);
  editRef.current = editMode;
  const textareaRef = useRef(null);
  const lineGutterRef = useRef(null);

  useEffect(() => {
    if (!file?.uploadId) {
      setError("No file selected. Go back to File Structure and pick a file.");
      setLoading(false);
      return;
    }
    getFileContent(file.uploadId, file.path)
      .then((res) => {
        if (res.error) setError(res.error);
        else setData(res);
      })
      .catch(() => setError("Failed to load file content."))
      .finally(() => setLoading(false));
  }, [file]);

  const reloadContent = () =>
    getFileContent(file.uploadId, file.path).then((res) => {
      if (res.error) return;
      // never overwrite what the user is typing — only refresh the bug list while editing
      setData((prev) => (editRef.current && prev ? { ...prev, bugs: res.bugs } : res));
    });

  // Live: the server pushes "bugs_changed" when the AI Bug Fixer, a teammate or a re-analysis
  // changes this file's bugs/code — update right away, no refresh needed.
  useEffect(() => {
    if (!file?.uploadId) return undefined;
    return onBugsChanged(() => { reloadContent(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const handleAiFinished = (job) => {
    const me = (job?.files || []).find((f) => f.path === file.path || f.name === file.name);
    reloadContent();
    if (showHistory) loadActivity();
    if (me?.undone) setAiNote(me.status === "fixed" ? "The AI fix was undone — the original code is back." : "Bugs re-opened.");
    else if (me?.status === "fixed") setAiNote("AI Bug Fixer fixed this file and marked its bugs as Fixed.");
    else if (me?.status === "unchanged" && me.resolved_bugs > 0)
      setAiNote("AI reviewed the whole file and found no real bug — the ML flag was closed as a false positive. You can re-open it with Undo or from Bug Reports.");
    else if (me?.status === "unchanged") setAiNote("AI reviewed the whole file — no bugs found.");
    else setAiNote("");
  };

  const loadActivity = () => {
    if (!file?.uploadId) return;
    setActivityLoading(true);
    getFileActivity(file.uploadId, file.path)
      .then((res) => setActivity(res.activity || []))
      .finally(() => setActivityLoading(false));
  };

  useEffect(() => {
    if (showHistory) loadActivity();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHistory, file]);

  const openBugs = useMemo(() => (data?.bugs || []).filter((b) => !isResolved(b)), [data]);
  const resolvedBugs = useMemo(() => (data?.bugs || []).filter(isResolved), [data]);

  // only unresolved bugs are highlighted in the code
  const bugLines = useMemo(() => {
    const map = {};
    openBugs.forEach((b) => {
      map[b.line_number] = b;
    });
    return map;
  }, [openBugs]);

  const handleCopy = () => {
    if (!data?.content) return;
    navigator.clipboard.writeText(data.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    window.open(getDownloadUrl(file.uploadId, file.path), "_blank");
  };

  const handleOpenVSCode = () => {
    if (!data?.abs_path) return;
    const firstBugLine = openBugs[0]?.line_number;
    const cleanPath = data.abs_path.replace(/\\/g, "/");
    const uri = `vscode://file/${cleanPath}${firstBugLine ? `:${firstBugLine}` : ""}`;
    window.location.href = uri;
    setVscodeHint(true);
    setTimeout(() => setVscodeHint(false), 4000);
  };

  const startEdit = () => {
    setEditedContent(data.content);
    setSaveResult(null);
    setSaveError("");
    setEditMode(true);
  };

  const cancelEdit = () => {
    setEditMode(false);
    setSaveError("");
  };

  const handleSaveReanalyze = async () => {
    setSaving(true);
    setSaveError("");
    const res = await reanalyzeFile(file.uploadId, userId, userName, file.path || "", editedContent);
    setSaving(false);
    if (res.error) {
      setSaveError(res.error);
      return;
    }
    setData((prev) => ({ ...prev, content: editedContent, bugs: res.bugs || [] }));
    setSaveResult(res);
    setEditMode(false);
    if (showHistory) loadActivity();
    setTimeout(() => setSaveResult(null), 6000);
  };

  const handleEditorScroll = () => {
    if (lineGutterRef.current && textareaRef.current) {
      lineGutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const lines = (editMode ? editedContent : data?.content || "").split("\n");

  return (
    <Sidebar>
      <div className="cv-page">
        <div className="cv-breadcrumb">
          <span onClick={() => navigate(-1)}>‹ Back</span>
          <span>&gt;</span>
          <strong>{file?.name || "—"}</strong>
        </div>

        {loading && <p style={{ padding: 24 }}>Loading file…</p>}
        {error && <p style={{ padding: 24, color: "#c00d0d" }}>{error}</p>}

        {data && (
          <>
            <div className="cv-file-header">
              <div className="cv-file-info">
                <div className="cv-file-icon">
                  <FaFileCode />
                </div>
                <div>
                  <h1>{data.filename}</h1>
                  <p>
                    {lines.length} lines
                    {openBugs.length > 0 ? (
                      <>
                        {" "}
                        &nbsp;•&nbsp; {openBugs.length} bug{openBugs.length > 1 ? "s" : ""} found
                      </>
                    ) : resolvedBugs.length > 0 ? (
                      <>
                        {" "}
                        &nbsp;•&nbsp; <span style={{ color: "var(--success)", fontWeight: 600 }}>No open bugs</span>
                        {" "}({resolvedBugs.length} resolved)
                      </>
                    ) : null}
                    {data.truncated && " • (truncated preview)"}
                  </p>
                </div>
              </div>

              <div className="cv-actions">
                {editMode ? (
                  <>
                    <button className="cv-copy-button" onClick={cancelEdit} disabled={saving}>
                      <FaTimes />
                      Cancel
                    </button>
                    <button className="cv-vscode-button" onClick={handleSaveReanalyze} disabled={saving}>
                      <FaSave />
                      {saving ? "Reanalyzing…" : "Save & Reanalyze"}
                    </button>
                  </>
                ) : (
                  <>
                    <AIFixButton compact onClick={() => setAiOpen(true)} title="Let Claude fix the bugs in this file">
                      AI Bug Fixer
                    </AIFixButton>
                    <button
                      className="cv-copy-button"
                      onClick={() => setShowHistory((v) => !v)}
                    >
                      <FaHistory />
                      History
                    </button>
                    <button className="cv-download-button" onClick={handleDownload}>
                      <FaDownload />
                      Download
                    </button>
                    <button className="cv-copy-button" onClick={handleCopy}>
                      <FaCopy />
                      {copied ? "Copied!" : "Copy"}
                    </button>
                    <button className="cv-copy-button" onClick={startEdit}>
                      <FaPen />
                      Edit
                    </button>
                    <button className="cv-vscode-button" onClick={handleOpenVSCode}>
                      <FaCode />
                      Open in VS Code
                    </button>
                  </>
                )}
              </div>
            </div>

            {vscodeHint && (
              <div className="cv-vscode-hint">
                Asking your browser to open VS Code — if nothing happens, VS Code's
                "vscode://" link handler isn't registered on this machine.
              </div>
            )}

            {saveError && (
              <div className="cv-vscode-hint" style={{ background: "#fef2f2", color: "#b91c1c", borderColor: "#fecaca" }}>
                {saveError}
              </div>
            )}

            {saveResult && (
              <div className="cv-vscode-hint" style={{ background: "#f0fdf4", color: "#166534", borderColor: "#bbf7d0", display: "flex", alignItems: "center", gap: 8 }}>
                <FaCheckCircle />
                {saveResult.bugs_after === 0
                  ? "Reanalyzed — no bugs found in this file anymore."
                  : `Reanalyzed — ${saveResult.bugs_after} bug${saveResult.bugs_after === 1 ? "" : "s"} found in this file now (was ${saveResult.bugs_before}).`}
              </div>
            )}

            {aiNote && (
              <div className="cv-vscode-hint" style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--ai-soft)", color: "var(--ai-text)", borderColor: "var(--ai-border)" }}>
                <FaCheckCircle />
                {aiNote}
                <button
                  type="button"
                  onClick={() => setAiNote("")}
                  aria-label="Dismiss"
                  style={{ marginLeft: "auto", background: "none", border: 0, cursor: "pointer", color: "inherit", padding: 4 }}
                >
                  <FaTimes />
                </button>
              </div>
            )}

            {showHistory && (
              <div className="cv-code-card" style={{ marginBottom: 16, padding: 16 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: "#1e293b", marginBottom: 10 }}>
                  Activity on this file
                </div>
                {activityLoading && <p style={{ color: "#94a3b8", fontSize: 13 }}>Loading…</p>}
                {!activityLoading && activity.length === 0 && (
                  <p style={{ color: "#94a3b8", fontSize: 13 }}>No reanalysis history yet for this file.</p>
                )}
                {activity.map((a) => (
                  <div
                    key={a._id}
                    style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0", borderBottom: "1px solid #eee" }}
                  >
                    <Avatar name={a.user_name} avatarUrl={a.user_avatar} size={28} fontSize={11.5} />
                    <div style={{ fontSize: 13, color: "#334155" }}>
                      <strong>{a.user_name}</strong>
                      {a.user_verified && <VerifiedBadge size={11} />}
                      {" "}{activityLabel(a)}
                      <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 2 }}>{timeAgo(a.created_at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {openBugs.length > 0 && (
              <div className="cv-code-card" style={{ marginBottom: 16, padding: 16 }}>
                {openBugs.map((b) => (
                  <div
                    key={b._id}
                    style={{
                      display: "flex",
                      gap: 10,
                      alignItems: "flex-start",
                      padding: "8px 0",
                      borderBottom: "1px solid #eee",
                    }}
                  >
                    <FaExclamationTriangle color="#c00d0d" style={{ marginTop: 3 }} />
                    <div>
                      <strong>
                        Line {b.line_number} — {b.type} ({b.severity})
                      </strong>
                      <p style={{ margin: "4px 0" }}>{b.description}</p>
                      <p style={{ margin: 0, color: "#555" }}>
                        <em>Fix:</em> {b.suggested_fix}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {resolvedBugs.length > 0 && (
              <div className="cv-code-card cv-resolved" style={{ marginBottom: 16, padding: 16 }}>
                <div className="cv-resolved-title">
                  <FaCheckCircle aria-hidden="true" /> Resolved ({resolvedBugs.length})
                </div>
                {resolvedBugs.map((b) => (
                  <div key={b._id} className="cv-resolved-row">
                    <div>
                      <strong>Line {b.line_number} — {b.type} ({b.severity})</strong>
                      <span className="cv-resolved-chip">{resolutionLabel(b)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="cv-code-card">
              <div className="cv-code-editor">
                <div className="cv-line-numbers" ref={lineGutterRef}>
                  {lines.map((_, index) => (
                    <span
                      key={index}
                      style={
                        !editMode && bugLines[index + 1]
                          ? { background: "#fee2e2", color: "#b91c1c", fontWeight: "bold" }
                          : undefined
                      }
                    >
                      {index + 1}
                    </span>
                  ))}
                </div>

                {editMode ? (
                  <textarea
                    ref={textareaRef}
                    className="cv-code-textarea"
                    value={editedContent}
                    onChange={(e) => setEditedContent(e.target.value)}
                    onScroll={handleEditorScroll}
                    spellCheck={false}
                    autoFocus
                  />
                ) : (
                  <pre className="cv-code-content">
                    <code>
                      {lines.map((line, index) => (
                        <div
                          key={index}
                          style={
                            bugLines[index + 1]
                              ? { background: "#fef2f2", display: "block" }
                              : { display: "block" }
                          }
                        >
                          {line || " "}
                        </div>
                      ))}
                    </code>
                  </pre>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <AIFixPanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        uploadId={file?.uploadId}
        filename={file?.name}
        scopeLabel="This file"
        paths={[file?.path || file?.name]}
        onFinished={handleAiFinished}
      />
    </Sidebar>
  );
}

export default CodeViewer;
