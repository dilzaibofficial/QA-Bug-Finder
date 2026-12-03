import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
import AIFixPanel, { AIFixButton } from "./AIFixPanel";
import "./filestructure.css";
import { getUploadTree, getDownloadUrl, openInVSCode } from "../api";
import { onBugsChanged } from "../socket";
import { FaFolder, FaDownload, FaEye, FaCode } from "react-icons/fa";

// Source files the AI Bug Fixer can work on (kept in sync with the server's list).
const FIXABLE_EXT = new Set([
  "py", "js", "jsx", "ts", "tsx", "java", "c", "cpp", "h", "hpp", "cs", "php", "rb", "go", "kt", "swift", "rs",
]);
const isFixable = (name) => FIXABLE_EXT.has((name.split(".").pop() || "").toLowerCase());

const fixableFilesUnder = (node) =>
  node.type === "file"
    ? (isFixable(node.name) ? [node] : [])
    : (node.children || []).flatMap(fixableFilesUnder);

// A checkbox that can show the "some children selected" state.
function TriCheck({ checked, indeterminate, onChange, label }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate; }, [indeterminate]);
  return (
    <label className="fs-check" onClick={(e) => e.stopPropagation()}>
      <input ref={ref} type="checkbox" checked={checked} onChange={onChange} aria-label={label} />
    </label>
  );
}

function formatSize(bytes) {
  if (!bytes) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function fileExtLabel(name) {
  const ext = name.split(".").pop().toUpperCase();
  return ext.length <= 4 ? ext : ext.slice(0, 4);
}

function TreeNode({ node, depth, expanded, toggle, onOpenFile, uploadId, selected, onToggleFiles }) {
  const isFolder = node.type === "folder";
  const isOpen = expanded[node.path] !== false; // default expanded
  const fixable = useMemo(() => fixableFilesUnder(node), [node]);
  const pickedCount = fixable.filter((f) => selected[f.path]).length;

  return (
    <>
      <div
        className={`fs-tree-row ${!isFolder ? "file-row" : ""}`}
        style={{ paddingLeft: depth * 18 }}
        onClick={() => (isFolder ? toggle(node.path) : onOpenFile(node))}
      >
        {isFolder ? (
          <button
            className="fs-arrow"
            onClick={(e) => {
              e.stopPropagation();
              toggle(node.path);
            }}
          >
            {isOpen ? "⌄" : "›"}
          </button>
        ) : (
          <span className="fs-arrow" />
        )}

        {isFolder ? (
          <>
            {fixable.length > 0 && (
              <TriCheck
                checked={pickedCount === fixable.length}
                indeterminate={pickedCount > 0 && pickedCount < fixable.length}
                onChange={(e) => onToggleFiles(fixable.map((f) => f.path), e.target.checked)}
                label={`Select all fixable files in ${node.name}`}
              />
            )}
            <span className="fs-folder-icon">
              <FaFolder />
            </span>
            <span className="fs-folder-name clickable">{node.name}</span>
          </>
        ) : (
          <>
            {fixable.length > 0 ? (
              <TriCheck
                checked={!!selected[node.path]}
                onChange={(e) => onToggleFiles([node.path], e.target.checked)}
                label={`Select ${node.name} for the AI Bug Fixer`}
              />
            ) : (
              <span className="fs-check-spacer" aria-hidden="true" />
            )}
            <span className="fs-file-icon">{fileExtLabel(node.name)}</span>
            <span className="fs-file-name">{node.name}</span>
            {node.bugCount > 0 && (
              <span className="fs-type-badge" style={{ marginLeft: 8, background: "#fee2e2", color: "#b91c1c" }}>
                {node.bugCount} bug{node.bugCount > 1 ? "s" : ""}
              </span>
            )}
            <span className="fs-file-size">{formatSize(node.size)}</span>
            <button
              className="fs-row-download"
              title="Open in VS Code"
              onClick={(e) => {
                e.stopPropagation();
                openInVSCode(uploadId, node.path);
              }}
            >
              <FaCode />
            </button>
            <button
              className="fs-row-download"
              title="Download this file"
              onClick={(e) => {
                e.stopPropagation();
                window.open(getDownloadUrl(uploadId, node.path), "_blank");
              }}
            >
              <FaDownload />
            </button>
          </>
        )}
      </div>

      {isFolder && isOpen && (
        <div className="fs-tree-children">
          {node.children.map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              toggle={toggle}
              onOpenFile={onOpenFile}
              uploadId={uploadId}
              selected={selected}
              onToggleFiles={onToggleFiles}
            />
          ))}
        </div>
      )}
    </>
  );
}

function FileStructure() {
  const location = useLocation();
  const navigate = useNavigate();

  const selectedFile = location.state?.file;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [expanded, setExpanded] = useState({});

  // AI Bug Fixer: which files the user ticked (path -> true) and the modal state
  const [selected, setSelected] = useState({});
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPaths, setAiPaths] = useState(null);
  const [aiNote, setAiNote] = useState("");

  useEffect(() => {
    if (!selectedFile?.uploadId) {
      setError("No file selected. Go back to Uploaded Logs and open a file.");
      setLoading(false);
      return;
    }
    getUploadTree(selectedFile.uploadId)
      .then((res) => {
        if (res.error) setError(res.error);
        else setData(res);
      })
      .catch(() => setError("Failed to load file structure."))
      .finally(() => setLoading(false));
  }, [selectedFile]);

  // Refresh bug counts in place (no loading flash)
  const reloadTree = useCallback(() => {
    if (!selectedFile?.uploadId) return;
    getUploadTree(selectedFile.uploadId).then((res) => { if (!res.error) setData(res); });
  }, [selectedFile]);

  // Live: the server pushes "bugs_changed" whenever the AI Bug Fixer (or a teammate, or a
  // re-analysis) changes bugs, so counts update by themselves — no manual refresh.
  useEffect(() => onBugsChanged(reloadTree), [reloadTree]);

  // After an AI run: reload + say what happened
  const refreshTree = useCallback((job) => {
    reloadTree();
    const files = job?.files || [];
    const fixed = files.filter((f) => f.status === "fixed" && !f.undone).length;
    const closed = files.filter((f) => f.status === "unchanged" && f.resolved_bugs > 0 && !f.undone).length;
    const parts = [];
    if (fixed) parts.push(`fixed ${fixed} file${fixed === 1 ? "" : "s"} and marked their bugs as Fixed`);
    if (closed) parts.push(`reviewed ${closed} file${closed === 1 ? "" : "s"} and found no real bug (ML flag closed)`);
    setAiNote(parts.length ? `AI Bug Fixer ${parts.join(", and ")}.` : "");
  }, [reloadTree]);

  const toggleFiles = (paths, on) =>
    setSelected((prev) => {
      const next = { ...prev };
      paths.forEach((p) => { if (on) next[p] = true; else delete next[p]; });
      return next;
    });

  const toggle = (path) => {
    setExpanded((prev) => ({ ...prev, [path]: prev[path] === false ? true : false }));
  };

  const openCodeFile = (node) => {
    navigate("/code-viewer", {
      state: {
        file: {
          name: node.name,
          path: node.path,
          uploadId: selectedFile.uploadId,
        },
      },
    });
  };

  const allFiles = useMemo(() => {
    const walk = (nodes) => nodes.flatMap((n) => (n.type === "file" ? [n] : walk(n.children || [])));
    return data ? walk(data.tree || []) : [];
  }, [data]);
  const fixableFiles = useMemo(() => allFiles.filter((f) => isFixable(f.name)), [allFiles]);
  const flaggedFixable = useMemo(() => fixableFiles.filter((f) => f.bugCount > 0), [fixableFiles]);
  const selectedPaths = fixableFiles.map((f) => f.path).filter((p) => selected[p]);
  const isZipUpload = !(data && data.tree.length === 1 && data.tree[0].type === "file");

  const openAiFixer = () => {
    // nothing ticked → "fix what the ML model flagged"; otherwise exactly the ticked files
    setAiPaths(selectedPaths.length ? selectedPaths : null);
    setAiOpen(true);
  };

  const totalBugs = useMemo(() => {
    if (!data) return 0;
    const walk = (nodes) =>
      nodes.reduce(
        (sum, n) => sum + (n.type === "file" ? n.bugCount || 0 : walk(n.children || [])),
        0
      );
    return walk(data.tree || []);
  }, [data]);

  return (
    <Sidebar>
      <div className="fs-page">
        <div className="fs-breadcrumb">
          <span className="fs-breadcrumb-home" onClick={() => navigate("/tlu")}>
            ‹ Uploaded Logs
          </span>
          <span className="fs-breadcrumb-separator">&gt;</span>
          <span className="fs-breadcrumb-current">{selectedFile?.name || "—"}</span>
        </div>

        {loading && <p style={{ padding: 24 }}>Loading file structure…</p>}
        {error && <p style={{ padding: 24, color: "#c00d0d" }}>{error}</p>}

        {data && (
          <>
            <div className="fs-file-header">
              <div className="fs-file-main">
                <div className="fs-large-file-icon">{data.file_type}</div>
                <div className="fs-file-title-area">
                  <div className="fs-title-row">
                    <h1>{data.filename}</h1>
                    <span className="fs-type-badge">{data.file_type}</span>
                  </div>
                  <p>
                    Uploaded: {new Date(data.upload_date).toLocaleString()}
                    <span className="fs-divider">|</span>
                    Size: {formatSize(data.size)}
                    <span className="fs-divider">|</span>
                    Bugs found: {totalBugs}
                  </p>
                </div>
              </div>

              {data.tree.length === 1 && data.tree[0].type === "file" && (
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    className="fs-view-button"
                    onClick={() => openCodeFile(data.tree[0])}
                  >
                    <FaEye /> &nbsp; Open in Viewer
                  </button>
                  <button
                    className="fs-view-button"
                    style={{ background: "#1e293b" }}
                    onClick={() => openInVSCode(selectedFile.uploadId, data.tree[0].path)}
                  >
                    <FaCode /> &nbsp; Open in VS Code
                  </button>
                  {isFixable(data.tree[0].name) && (
                    <AIFixButton compact onClick={openAiFixer} title="Let Claude fix the bugs in this file">
                      AI Bug Fixer
                    </AIFixButton>
                  )}
                </div>
              )}
            </div>

            <div className="fs-content">
              <div className="fs-structure-card">
                <div className="fs-card-title">File Structure</div>

                {isZipUpload && fixableFiles.length > 0 && (
                  <div className="fs-ai-bar">
                    <div className="fs-ai-info">
                      <strong>
                        {selectedPaths.length
                          ? `${selectedPaths.length} file${selectedPaths.length === 1 ? "" : "s"} selected`
                          : `${flaggedFixable.length} flagged file${flaggedFixable.length === 1 ? "" : "s"}`}
                      </strong>
                      <span>Tick files to fix just those — or fix everything the ML flagged.</span>
                    </div>
                    <div className="fs-ai-actions">
                      <button
                        type="button"
                        className="fs-ai-link"
                        onClick={() => setSelected(Object.fromEntries(flaggedFixable.map((f) => [f.path, true])))}
                        disabled={!flaggedFixable.length}
                      >
                        Select flagged
                      </button>
                      {selectedPaths.length > 0 && (
                        <button type="button" className="fs-ai-link" onClick={() => setSelected({})}>Clear</button>
                      )}
                      <AIFixButton compact onClick={openAiFixer}>
                        {selectedPaths.length ? `Fix ${selectedPaths.length} selected` : "AI Bug Fixer"}
                      </AIFixButton>
                    </div>
                  </div>
                )}

                {aiNote && (
                  <div className="fs-ai-note" role="status">
                    {aiNote}
                    <button type="button" onClick={() => setAiNote("")} aria-label="Dismiss">×</button>
                  </div>
                )}

                <div className="fs-tree">
                  {data.tree.map((node) => (
                    <TreeNode
                      key={node.path}
                      node={node}
                      depth={0}
                      expanded={expanded}
                      toggle={toggle}
                      onOpenFile={openCodeFile}
                      uploadId={selectedFile.uploadId}
                      selected={selected}
                      onToggleFiles={toggleFiles}
                    />
                  ))}
                </div>
              </div>

              <div className="fs-details-card">
                <div className="fs-details-icon">
                  <FaFolder />
                </div>
                <h2>{data.filename}</h2>
                <p className="fs-details-subtitle">{data.file_type} File</p>

                <div className="fs-detail-line">
                  <span>Type</span>
                  <strong>{data.file_type}</strong>
                </div>
                <div className="fs-detail-line">
                  <span>Size</span>
                  <strong>{formatSize(data.size)}</strong>
                </div>
                <div className="fs-detail-line">
                  <span>Bugs Found</span>
                  <strong>{totalBugs}</strong>
                </div>

                <button
                  className="fs-download-button"
                  onClick={() => window.open(getDownloadUrl(selectedFile.uploadId), "_blank")}
                >
                  <FaDownload /> &nbsp; Download
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {data && (
        <AIFixPanel
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          uploadId={selectedFile?.uploadId}
          filename={data.filename}
          scopeLabel={aiPaths ? `${aiPaths.length} selected file${aiPaths.length === 1 ? "" : "s"}` : isZipUpload ? "Flagged files" : "This file"}
          paths={aiPaths}
          onFinished={refreshTree}
        />
      )}
    </Sidebar>
  );
}

export default FileStructure;
