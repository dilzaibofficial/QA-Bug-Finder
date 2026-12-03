import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
import AIFixPanel, { AIFixButton } from "./AIFixPanel";
import { FaCloudUploadAlt, FaRobot, FaFolderOpen, FaFileCode, FaTimes } from "react-icons/fa";
import { uploadFile, uploadFiles, getUploadStatus, aiFixStatus } from "../api";
import "./upload.css";

const ALLOWED = [".log", ".txt", ".zip", ".java", ".py", ".js", ".ts", ".cpp", ".c", ".cs"];
// Same folders the server ignores — filtering here keeps node_modules etc. from ever being uploaded.
const JUNK_DIRS = new Set([
  "node_modules", ".git", "__pycache__", "venv", ".venv", "dist", "build", "__macosx", ".idea", ".vscode", ".next",
]);
const MAX_ITEMS = 500;

const extOf = (name) => "." + (name.split(".").pop() || "").toLowerCase();

/* Keep only supported files outside junk folders. Returns { kept, skipped }. */
function filterItems(raw) {
  const kept = [];
  let skipped = 0;
  const multi = raw.length > 1;
  raw.forEach((it) => {
    const parts = it.path.split("/");
    const junk = parts.slice(0, -1).some((p) => JUNK_DIRS.has(p.toLowerCase()) || p.startsWith("."));
    const ext = extOf(it.file.name);
    if (junk || !ALLOWED.includes(ext) || (multi && ext === ".zip")) skipped += 1;
    else kept.push(it);
  });
  return { kept, skipped };
}

/* Folder drag-and-drop: walk the dropped directory entries (skipping junk folders without reading them). */
const readAllEntries = (reader) =>
  new Promise((resolve, reject) => {
    const all = [];
    const next = () =>
      reader.readEntries((batch) => {
        if (!batch.length) resolve(all);
        else { all.push(...batch); next(); }
      }, reject);
    next();
  });

const entryToFile = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));

async function walkEntry(entry, out, depth = 0) {
  if (out.length > 5000) return; // runaway drop (e.g. a whole drive) — stop reading
  if (entry.isFile) {
    try { out.push({ file: await entryToFile(entry), path: entry.fullPath.replace(/^\//, "") }); } catch { /* unreadable */ }
  } else if (entry.isDirectory) {
    const name = entry.name.toLowerCase();
    if (depth > 0 && (JUNK_DIRS.has(name) || name.startsWith("."))) return;
    const children = await readAllEntries(entry.createReader());
    for (const c of children) await walkEntry(c, out, depth + 1);
  }
}

function Upload() {
  const navigate = useNavigate();
  const fileRef = useRef();
  const folderRef = useRef();

  const [items, setItems] = useState([]);          // [{ file, path }]
  const [skipped, setSkipped] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState(null);      // last upload response (upload_id …)
  const [subscribed, setSubscribed] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiAuto, setAiAuto] = useState(false);

  const userId = localStorage.getItem("user_id") || "demo_user";
  const claudeMode = localStorage.getItem("claude_mode") === "true";

  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
    aiFixStatus(userId).then((s) => setSubscribed(!!s.subscribed)).catch(() => {});
  }, [userId]);

  const takeItems = (raw, label) => {
    if (!raw.length) return;
    const { kept, skipped: sk } = filterItems(raw);
    setResult(null);
    if (!kept.length) {
      setItems([]); setSkipped(sk);
      setMessage("No supported files found. Allowed: " + ALLOWED.join(", "));
      setStatus("error");
      return;
    }
    if (kept.length > MAX_ITEMS) {
      setItems([]); setSkipped(0);
      setMessage(`Too many files (${kept.length}). Select at most ${MAX_ITEMS}, or upload a .zip.`);
      setStatus("error");
      return;
    }
    setItems(kept); setSkipped(sk); setStatus("idle");
    setMessage(label && sk ? `${sk} unsupported file${sk === 1 ? "" : "s"} left out.` : "");
  };

  const onFilesPicked = (e) => {
    const raw = Array.from(e.target.files || []).map((file) => ({ file, path: file.name }));
    e.target.value = "";
    if (raw.length === 1 && !ALLOWED.includes(extOf(raw[0].file.name))) {
      setMessage("Unsupported file type. Allowed: " + ALLOWED.join(", "));
      setStatus("error");
      return;
    }
    takeItems(raw, true);
  };

  const onFolderPicked = (e) => {
    const raw = Array.from(e.target.files || []).map((file) => ({ file, path: file.webkitRelativePath || file.name }));
    e.target.value = "";
    takeItems(raw, true);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setDragging(false);
    const dtItems = Array.from(e.dataTransfer.items || []);
    const entries = dtItems.map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    if (entries.some((en) => en.isDirectory)) {
      setMessage("Reading folder…"); setStatus("idle");
      const raw = [];
      for (const en of entries) await walkEntry(en, raw);
      takeItems(raw, true);
      return;
    }
    const raw = Array.from(e.dataTransfer.files || []).map((file) => ({ file, path: file.name }));
    if (raw.length === 1 && !ALLOWED.includes(extOf(raw[0].file.name))) {
      setMessage("Unsupported file type. Allowed: " + ALLOWED.join(", "));
      setStatus("error");
      return;
    }
    takeItems(raw, true);
  };

  const clearSelection = () => { setItems([]); setSkipped(0); setMessage(""); setStatus("idle"); setResult(null); };

  const handleUpload = async (thenFix = false) => {
    if (!items.length) { setMessage("Please select a file or folder first."); setStatus("error"); return; }

    setStatus("uploading");
    setMessage(items.length > 1 ? `Uploading ${items.length} files...` : "Uploading file...");
    setResult(null);

    try {
      const single = items.length === 1 && items[0].path === items[0].file.name;
      const res = single
        ? await uploadFile(items[0].file, userId, claudeMode)
        : await uploadFiles(items, userId, claudeMode);
      if (res.error) { setStatus("error"); setMessage(res.error); return; }
      setResult(res);

      setStatus("processing");
      setMessage(
        claudeMode
          ? "ML model analyzing... then Claude AI will enhance each bug. This may take longer."
          : "AI is analyzing your file. Please wait..."
      );

      const poll = setInterval(async () => {
        try {
          const s = await getUploadStatus(res.analysis_id);
          if (s.status === "completed") {
            clearInterval(poll);
            setStatus("done");
            const bundled = res.bundle ? ` (${res.bundle.kept} files${res.bundle.skipped ? `, ${res.bundle.skipped} left out` : ""})` : "";
            setMessage(
              `Analysis complete${bundled}! Found ${s.total_bugs || 0} bug(s).` +
              (claudeMode ? " Claude AI enhanced results are ready." : "")
            );
            if (thenFix) { setAiAuto(true); setAiOpen(true); }
          } else if (s.status === "failed") {
            clearInterval(poll);
            setStatus("error");
            setMessage("Analysis failed. Please try again.");
          }
        } catch { clearInterval(poll); }
      }, 2000);

      setTimeout(() => clearInterval(poll), 300000); // 5 min timeout for Claude mode
    } catch {
      setStatus("error");
      setMessage("Server error. Make sure the backend is running.");
    }
  };

  const busy = status === "uploading" || status === "processing";
  const first = items[0];
  const folderName = first && first.path.includes("/") ? first.path.split("/")[0] : "";
  const isMulti = items.length > 1 || (first && first.path !== first.file.name);
  const totalKb = items.reduce((n, it) => n + it.file.size, 0) / 1024;

  return (
    <Sidebar>
      <div className="upload-container">

        {/* Claude mode banner */}
        {claudeMode && (
          <div style={{
            display: "flex", alignItems: "center", gap: "10px",
            background: "#f3e8ff", border: "1px solid #ddd6fe",
            borderRadius: "10px", padding: "10px 16px", marginBottom: "16px",
            fontSize: "13px", color: "#7c3aed"
          }}>
            <FaRobot size={16} />
            <span>
              <b>Claude AI Mode is ON</b> — each bug will be enhanced with Claude's deep analysis
              and corrected code. Upload may take longer. <a href="/settings" style={{ color: "#7c3aed" }}>Change in Settings →</a>
            </span>
          </div>
        )}

        <div
          className={`upload-box${dragging ? " dragging" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileRef.current.click()}
          style={{ cursor: "pointer" }}
        >
          <FaCloudUploadAlt className="cloud-icon" />
          {items.length ? (
            <>
              <h3>{isMulti ? (folderName ? `Folder: ${folderName}` : `${items.length} files selected`) : first.file.name}</h3>
              <p>
                {isMulti ? `${items.length} file${items.length === 1 ? "" : "s"} · ` : ""}
                {totalKb.toFixed(1)} KB — click or drop to change
              </p>
            </>
          ) : (
            <>
              <h3>Drag & Drop Files or a Folder Here, or Browse</h3>
              <p>Supported formats: .log, .txt, .zip, .java, .py, .js, .ts, .cpp, .c, .cs</p>
            </>
          )}
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={ALLOWED.join(",")}
            style={{ display: "none" }}
            onChange={onFilesPicked}
          />
          <input
            ref={folderRef}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={onFolderPicked}
          />
        </div>

        {/* choose files / folder */}
        <div className="up-picks">
          <button type="button" className="up-pick" onClick={() => fileRef.current.click()} disabled={busy}>
            <FaFileCode aria-hidden="true" /> Choose files
          </button>
          <button type="button" className="up-pick" onClick={() => folderRef.current.click()} disabled={busy}>
            <FaFolderOpen aria-hidden="true" /> Choose folder
          </button>
        </div>

        {isMulti && (
          <div className="up-selection">
            <div className="up-selection-head">
              <strong>{items.length} file{items.length === 1 ? "" : "s"} ready</strong>
              {skipped > 0 && <span>{skipped} unsupported left out</span>}
              <button type="button" onClick={clearSelection} disabled={busy} aria-label="Clear selection">
                <FaTimes aria-hidden="true" /> Clear
              </button>
            </div>
            <ul>
              {items.slice(0, 5).map((it) => <li key={it.path} title={it.path}>{it.path}</li>)}
              {items.length > 5 && <li className="more">+ {items.length - 5} more</li>}
            </ul>
          </div>
        )}

        {message && (
          <div style={{
            textAlign: "center", padding: "10px", marginTop: "10px", borderRadius: "8px",
            background: status === "error" ? "#fee2e2" : status === "done" ? "#dcfce7" :
                        claudeMode ? "#f3e8ff" : "#dbeafe",
            color: status === "error" ? "#dc2626" : status === "done" ? "#16a34a" :
                   claudeMode ? "#7c3aed" : "#1d4ed8",
          }}>
            {status === "processing" && (
              <span style={{ marginRight: "8px" }}>
                {claudeMode ? "🤖" : "⏳"}
              </span>
            )}
            {message}
          </div>
        )}

        <div className="upload-btn-wrapper up-actions">
          <button
            onClick={() => handleUpload(false)}
            disabled={busy}
            style={{
              opacity: busy ? 0.6 : 1,
              background: claudeMode ? "#7c3aed" : undefined,
            }}
          >
            {status === "uploading" ? "Uploading..." :
             status === "processing" ? (claudeMode ? "ML + Claude analyzing..." : "Analyzing...") :
             claudeMode ? "🤖 Upload & Analyze with Claude" : "Upload & Analyze"}
          </button>

          {status !== "done" && items.length > 0 && (
            <AIFixButton locked={!subscribed} disabled={busy} onClick={() => handleUpload(true)} className="up-ai"
              title={subscribed ? "Upload, analyze and let Claude fix the bugs" : "AI Bug Fixer is a Bug Plus feature"}>
              Upload &amp; AI Fix
            </AIFixButton>
          )}

          {status === "done" && (
            <>
              <button onClick={() => navigate("/reports")} style={{ background: "#16a34a" }}>
                View Report →
              </button>
              {result?.upload_id && (
                <AIFixButton locked={!subscribed} className="up-ai" onClick={() => { setAiAuto(false); setAiOpen(true); }}>
                  AI Bug Fixer
                </AIFixButton>
              )}
            </>
          )}
        </div>

      </div>

      {result?.upload_id && (
        <AIFixPanel
          open={aiOpen}
          onClose={() => { setAiOpen(false); setAiAuto(false); }}
          uploadId={result.upload_id}
          filename={result.filename}
          scopeLabel={result.bundle ? "Selected files" : "Uploaded file"}
          paths={null}
          autoStart={aiAuto}
        />
      )}
    </Sidebar>
  );
}

export default Upload;
