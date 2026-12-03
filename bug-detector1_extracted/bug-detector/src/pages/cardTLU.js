import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";

import Sidebar from "./Sidebar";
import {
  getHistory, toggleStar, deleteHistory, renameHistory, getDownloadUrl,
  getMyTeams, assignHistoryTeam, getActiveTeamId, openInVSCode,
} from "../api";
import { onBugsChanged } from "../socket";
import "./cardTLU.css";

function formatSize(bytes) {
  if (!bytes) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function iconFor(fileType) {
  const t = (fileType || "").toUpperCase();
  if (t === "ZIP") return { icon: "ZIP", cls: "zip-icon" };
  if (t === "PY") return { icon: "PY", cls: "python-icon" };
  if (t === "JS") return { icon: "JS", cls: "js-icon" };
  if (t === "SQL") return { icon: "SQL", cls: "sql-icon" };
  if (t === "TXT") return { icon: "TXT", cls: "txt-icon" };
  return { icon: "LOG", cls: "log-icon" };
}

// Renders the actions dropdown into document.body at a fixed screen
// position, so it can never get clipped by the table's scroll container.
function ActionMenuPortal({ anchorRect, onClose, children }) {
  const menuRef = useRef(null);

  useEffect(() => {
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) onClose();
    };
    document.addEventListener("mousedown", handleClick);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  const menuWidth = 145;
  const top = anchorRect.bottom + 6;
  const left = Math.min(anchorRect.right - menuWidth, window.innerWidth - menuWidth - 8);

  return createPortal(
    <div
      ref={menuRef}
      className="tlu-action-menu"
      style={{ position: "fixed", top, left, right: "auto" }}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body
  );
}

function CardTLU() {
  const navigate = useNavigate();

  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState("All Types");
  const [openMenu, setOpenMenu] = useState(null);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [renamingFile, setRenamingFile] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [assignTarget, setAssignTarget] = useState(null);
  const [myTeams, setMyTeams] = useState([]);
  const [toast, setToast] = useState("");

  const flash = (text) => {
    setToast(text);
    setTimeout(() => setToast(""), 2500);
  };

  useEffect(() => {
    const userId = localStorage.getItem("user_id") || "demo_user";
    const fetchHistory = (silent) =>
      getHistory(userId)
        .then((data) => {
          if (!data.error) setRecords(data.history || []);
        })
        .finally(() => !silent && setLoading(false));

    fetchHistory(false);
    const id = setInterval(() => fetchHistory(true), 6000); // real-time refresh
    const off = onBugsChanged(() => fetchHistory(true));

    getMyTeams(userId).then((res) => setMyTeams(res.teams || []));

    return () => { clearInterval(id); off(); };
  }, []);

  const files = useMemo(
    () =>
      records.map((r) => ({
        id: r._id,
        name: r.filename,
        type: r.file_type,
        date: formatDate(r.analyzed_on),
        size: formatSize(r.file_size),
        status: r.status === "completed" ? "Completed" : r.status,
        uploadId: r.upload_id,
        analysisId: r.analysis_id,
        totalBugs: r.total_bugs,
        starred: !!r.starred,
        ...iconFor(r.file_type),
      })),
    [records]
  );

  const fileTypes = useMemo(
    () => [...new Set(files.map((f) => f.type).filter(Boolean))],
    [files]
  );

  const filteredFiles = useMemo(() => {
    return files.filter((file) => {
      const searchMatch = file.name
        .toLowerCase()
        .includes(searchTerm.toLowerCase());
      const typeMatch = typeFilter === "All Types" || file.type === typeFilter;
      return searchMatch && typeMatch;
    });
  }, [files, searchTerm, typeFilter]);

  const getFileIcon = (file) => (
    <div className={`file-icon ${file.iconClass || file.cls}`}>{file.icon}</div>
  );

  const openFile = (file) => {
    if (!file.uploadId) return;
    navigate("/file-structure", { state: { file } });
  };

  const handleAction = (action, file) => {
    setOpenMenu(null);

    if (action === "open") {
      openFile(file);
      return;
    }
    if (action === "download") {
      window.open(getDownloadUrl(file.uploadId), "_blank");
      return;
    }
    if (action === "vscode") {
      openInVSCode(file.uploadId, "").then((res) => {
        flash(res.error || "Opening in VS Code…");
      });
      return;
    }
    if (action === "rename") {
      setRenamingFile(file);
      setRenameValue(file.name);
      return;
    }
    if (action === "pin") {
      toggleStar(file.id).then((res) => {
        if (res.error) return flash(res.error);
        setRecords((prev) =>
          prev.map((r) => (r._id === file.id ? { ...r, starred: res.starred } : r))
        );
        flash(res.starred ? "Pinned" : "Unpinned");
      });
      return;
    }
    if (action === "delete") {
      setDeleteTarget(file);
      return;
    }
    if (action === "assign") {
      setAssignTarget(file);
    }
  };

  const submitAssign = (teamId) => {
    if (!assignTarget) return;
    const userId = localStorage.getItem("user_id") || "demo_user";
    assignHistoryTeam(assignTarget.id, userId, teamId).then((res) => {
      if (res.error) return flash(res.error);
      // The file may no longer belong to the scope we're currently viewing.
      if ((teamId || "") !== (getActiveTeamId() || "")) {
        setRecords((prev) => prev.filter((r) => r._id !== assignTarget.id));
      }
      flash(teamId ? "Moved to project" : "Moved to Personal");
      setAssignTarget(null);
    });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    deleteHistory(deleteTarget.id).then((res) => {
      if (res.error) return flash(res.error);
      setRecords((prev) => prev.filter((r) => r._id !== deleteTarget.id));
      flash("Deleted");
      setDeleteTarget(null);
    });
  };

  const submitRename = () => {
    if (!renamingFile || !renameValue.trim()) return;
    renameHistory(renamingFile.id, renameValue.trim()).then((res) => {
      if (res.error) return flash(res.error);
      setRecords((prev) =>
        prev.map((r) => (r._id === renamingFile.id ? { ...r, filename: res.filename } : r))
      );
      flash("Renamed");
      setRenamingFile(null);
    });
  };

  const toggleMenu = (e, fileId) => {
    e.stopPropagation();
    if (openMenu === fileId) {
      setOpenMenu(null);
      return;
    }
    setMenuAnchor(e.currentTarget.getBoundingClientRect());
    setOpenMenu(fileId);
  };

  return (
    <Sidebar>
      <div className="tlu-page">
        <div className="tlu-page-header">
          <div>
            <h1>Uploaded Logs</h1>
            <p>All files uploaded to the platform</p>
          </div>
          <button className="tlu-upload-btn" onClick={() => navigate("/upload")}>
            <span className="tlu-upload-symbol">↑</span>
            <span>Upload New</span>
          </button>
        </div>

        <div className="tlu-toolbar">
          <div className="tlu-search-box">
            <span className="tlu-search-icon">⌕</span>
            <input
              type="text"
              placeholder="Search files by name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm !== "" && (
              <button
                className="tlu-clear-search"
                onClick={() => setSearchTerm("")}
                type="button"
              >
                ×
              </button>
            )}
          </div>

          <div className="tlu-filter">
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="All Types">All Types</option>
              {fileTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <span className="tlu-filter-arrow">▾</span>
          </div>
        </div>

        <div className="tlu-table-card">
          <div className="tlu-table-wrapper">
            <table className="tlu-table">
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Type</th>
                  <th>Uploaded Date</th>
                  <th>Size</th>
                  <th>Bugs</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan="7">
                      <div className="tlu-no-results">
                        <h3>Loading...</h3>
                      </div>
                    </td>
                  </tr>
                ) : filteredFiles.length > 0 ? (
                  filteredFiles.map((file) => (
                    <tr key={file.id}>
                      <td>
                        <div
                          className="tlu-file-name"
                          onClick={() => openFile(file)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") openFile(file);
                          }}
                        >
                          {getFileIcon(file)}
                          <span>{file.name}</span>
                        </div>
                      </td>
                      <td>
                        <span className="tlu-file-type">{file.type}</span>
                      </td>
                      <td>
                        <span className="tlu-date">{file.date}</span>
                      </td>
                      <td>
                        <span className="tlu-size">{file.size}</span>
                      </td>
                      <td>
                        <span className="tlu-size">{file.totalBugs}</span>
                      </td>
                      <td>
                        <span className="tlu-status">{file.status}</span>
                      </td>
                      <td className="tlu-actions-cell">
                        <button
                          className="tlu-actions-btn"
                          type="button"
                          onClick={(e) => toggleMenu(e, file.id)}
                        >
                          ⋮
                        </button>
                        {openMenu === file.id && menuAnchor && (
                          <ActionMenuPortal anchorRect={menuAnchor} onClose={() => setOpenMenu(null)}>
                            <button type="button" onClick={() => handleAction("open", file)}>
                              Open
                            </button>
                            <button type="button" onClick={() => handleAction("download", file)}>
                              Download
                            </button>
                            <button type="button" onClick={() => handleAction("vscode", file)}>
                              Open in VS Code
                            </button>
                            <button type="button" onClick={() => handleAction("rename", file)}>
                              Rename
                            </button>
                            <button type="button" onClick={() => handleAction("pin", file)}>
                              {file.starred ? "Unpin" : "Pin"}
                            </button>
                            <button type="button" onClick={() => handleAction("assign", file)}>
                              Assign to Project
                            </button>
                            <button
                              type="button"
                              className="delete-action"
                              onClick={() => handleAction("delete", file)}
                            >
                              Delete
                            </button>
                          </ActionMenuPortal>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="7">
                      <div className="tlu-no-results">
                        <div className="tlu-empty-icon">📄</div>
                        <h3>No files found</h3>
                        <p>No uploaded file matches your search.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="tlu-mobile-list">
            {filteredFiles.length > 0 ? (
              filteredFiles.map((file) => (
                <div
                  className="tlu-mobile-file"
                  key={file.id}
                  onClick={() => openFile(file)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") openFile(file);
                  }}
                >
                  <div className="tlu-mobile-file-top">
                    <div className="tlu-mobile-file-info">
                      {getFileIcon(file)}
                      <div>
                        <h4>{file.name}</h4>
                        <p>
                          {file.type} • {file.size}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="tlu-mobile-file-bottom">
                    <span>{file.date}</span>
                    <span className="tlu-status">{file.status}</span>
                  </div>
                </div>
              ))
            ) : (
              !loading && (
                <div className="tlu-mobile-empty">
                  <div className="tlu-empty-icon">📄</div>
                  <h3>No files found</h3>
                  <p>No uploaded file matches your search.</p>
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {toast && <div className="tlu-toast">{toast}</div>}

      {renamingFile && (
        <div className="tlu-modal-overlay" onClick={() => setRenamingFile(null)}>
          <div className="tlu-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Rename File</h3>
            <input
              type="text"
              value={renameValue}
              autoFocus
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitRename()}
            />
            <div className="tlu-modal-actions">
              <button className="tlu-modal-cancel" onClick={() => setRenamingFile(null)}>
                Cancel
              </button>
              <button className="tlu-modal-confirm" onClick={submitRename}>
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {assignTarget && (
        <div className="tlu-modal-overlay" onClick={() => setAssignTarget(null)}>
          <div className="tlu-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Assign "{assignTarget.name}" to…</h3>
            <div className="tlu-assign-list">
              <button className="tlu-assign-option" onClick={() => submitAssign("")}>
                🙍 Personal
              </button>
              {myTeams.map((t) => (
                <button
                  key={t.team_id}
                  className="tlu-assign-option"
                  onClick={() => submitAssign(t.team_id)}
                >
                  👥 {t.name}
                </button>
              ))}
            </div>
            <div className="tlu-modal-actions">
              <button className="tlu-modal-cancel" onClick={() => setAssignTarget(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="tlu-modal-overlay" onClick={() => setDeleteTarget(null)}>
          <div className="tlu-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete "{deleteTarget.name}"?</h3>
            <p className="tlu-modal-text">
              This removes it from your Uploaded Logs. This action cannot be undone.
            </p>
            <div className="tlu-modal-actions">
              <button className="tlu-modal-cancel" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button className="tlu-modal-danger" onClick={confirmDelete}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </Sidebar>
  );
}

export default CardTLU;
