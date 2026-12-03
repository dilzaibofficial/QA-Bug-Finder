import React, { useEffect, useMemo, useState } from "react";
import Sidebar from "./Sidebar";
import "./deleted.css";
import {
  FiTrash2, FiSearch, FiRotateCcw, FiCalendar, FiHardDrive, FiX,
  FiFileText, FiAlertCircle,
} from "react-icons/fi";
import { getDeletedHistory, restoreHistory, permanentDeleteHistory, emptyTrash } from "../api";

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
}

function formatSize(bytes) {
  if (!bytes) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function DeletedFiles() {
  const userId = localStorage.getItem("user_id") || "demo_user";

  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("Recently Deleted");
  const [selectedIds, setSelectedIds] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showEmptyTrash, setShowEmptyTrash] = useState(false);
  const [toast, setToast] = useState("");

  const flash = (text) => {
    setToast(text);
    setTimeout(() => setToast(""), 2500);
  };

  const load = (silent) => {
    if (!silent) setLoading(true);
    getDeletedHistory(userId)
      .then((res) => {
        if (!res.error) setRecords(res.history || []);
      })
      .finally(() => !silent && setLoading(false));
  };

  useEffect(() => {
    load(false);
    const id = setInterval(() => load(true), 6000); // real-time refresh
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalSizeText = useMemo(() => {
    const bytes = records.reduce((sum, r) => sum + (r.file_size || 0), 0);
    return formatSize(bytes);
  }, [records]);

  const filtered = useMemo(() => {
    let result = [...records];
    const q = search.trim().toLowerCase();
    if (q) result = result.filter((r) => r.filename?.toLowerCase().includes(q));

    if (sortBy === "File Name") result.sort((a, b) => (a.filename || "").localeCompare(b.filename || ""));
    if (sortBy === "Recently Deleted") result.sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));
    if (sortBy === "Oldest Deleted") result.sort((a, b) => new Date(a.deleted_at) - new Date(b.deleted_at));

    return result;
  }, [records, search, sortBy]);

  const allVisibleSelected = filtered.length > 0 && filtered.every((r) => selectedIds.includes(r._id));

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    const visibleIds = filtered.map((r) => r._id);
    setSelectedIds(allVisibleSelected ? (prev) => prev.filter((id) => !visibleIds.includes(id)) : [...new Set([...selectedIds, ...visibleIds])]);
    if (allVisibleSelected) setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
  };

  const restoreFile = (id) => {
    restoreHistory(id).then((res) => {
      if (res.error) return flash(res.error);
      setRecords((prev) => prev.filter((r) => r._id !== id));
      setSelectedIds((prev) => prev.filter((i) => i !== id));
      flash("File restored");
    });
  };

  const permanentlyDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget === "selected") {
      Promise.all(selectedIds.map((id) => permanentDeleteHistory(id))).then(() => {
        setRecords((prev) => prev.filter((r) => !selectedIds.includes(r._id)));
        setSelectedIds([]);
        flash("Files permanently deleted");
        setDeleteTarget(null);
      });
    } else {
      permanentDeleteHistory(deleteTarget._id).then((res) => {
        if (res.error) return flash(res.error);
        setRecords((prev) => prev.filter((r) => r._id !== deleteTarget._id));
        flash("Permanently deleted");
        setDeleteTarget(null);
      });
    }
  };

  const handleEmptyTrash = () => {
    emptyTrash(userId).then((res) => {
      if (res.error) return flash(res.error);
      setRecords([]);
      setSelectedIds([]);
      setShowEmptyTrash(false);
      flash("Trash emptied");
    });
  };

  return (
    <Sidebar>
      <div className="deleted-page">
        <div className="deleted-header">
          <div className="deleted-header-left">
            <div className="deleted-title-icon"><FiTrash2 /></div>
            <div>
              <h1>Deleted Files</h1>
              <p>Manage files that have been removed from your analysis history.</p>
            </div>
          </div>

          <button
            className="deleted-empty-trash-btn"
            onClick={() => records.length > 0 && setShowEmptyTrash(true)}
            disabled={records.length === 0}
          >
            <FiTrash2 /> Empty Trash
          </button>
        </div>

        {toast && <div className="deleted-toast">{toast}</div>}

        <div className="deleted-info-row">
          <div className="deleted-info-box">
            <div className="deleted-info-icon purple"><FiTrash2 /></div>
            <div>
              <span>Deleted Files</span>
              <strong>{records.length}</strong>
              <small>files in trash</small>
            </div>
          </div>

          <div className="deleted-info-box">
            <div className="deleted-info-icon blue"><FiHardDrive /></div>
            <div>
              <span>Total Size</span>
              <strong>{totalSizeText}</strong>
              <small>combined size</small>
            </div>
          </div>

          <div className="deleted-info-box">
            <div className="deleted-info-icon green"><FiCalendar /></div>
            <div>
              <span>Recently Deleted</span>
              <strong>{records.length > 0 ? formatDate(records[0].deleted_at) : "—"}</strong>
              <small>latest deletion</small>
            </div>
          </div>
        </div>

        <div className="deleted-list-card">
          <div className="deleted-toolbar">
            <label className="deleted-select-all">
              <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} />
              <span>Select All</span>
            </label>

            <div className="deleted-toolbar-right">
              <div className="deleted-search">
                <FiSearch />
                <input
                  type="text"
                  placeholder="Search deleted files..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="deleted-sort">
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                  <option>Recently Deleted</option>
                  <option>Oldest Deleted</option>
                  <option>File Name</option>
                </select>
              </div>
            </div>
          </div>

          {loading && <p style={{ padding: 20, color: "#94a3b8" }}>Loading…</p>}

          {!loading && filtered.length > 0 ? (
            <div className="deleted-file-list">
              {filtered.map((file) => (
                <div className="deleted-file-row" key={file._id}>
                  <input
                    className="deleted-row-checkbox"
                    type="checkbox"
                    checked={selectedIds.includes(file._id)}
                    onChange={() => toggleSelect(file._id)}
                  />

                  <div className="deleted-file-icon"><FiFileText /></div>

                  <div className="deleted-file-main">
                    <div className="deleted-file-title">
                      <h3>{file.filename}</h3>
                      <span className={`deleted-file-type deleted-type-${(file.file_type || "").toLowerCase()}`}>
                        {file.file_type}
                      </span>
                    </div>
                    <p>{file.file_path}</p>
                  </div>

                  <div className="deleted-date-info">
                    <div><FiCalendar /><span>Analyzed: {formatDate(file.analyzed_on)}</span></div>
                    <div><FiCalendar /><span>Deleted: {formatDate(file.deleted_at)}</span></div>
                  </div>

                  <div className="deleted-bug-info">
                    <div><FiFileText /><span>Total Bugs: {file.total_bugs}</span></div>
                    <div className="deleted-critical"><FiAlertCircle /><span>Critical: {file.critical_bugs}</span></div>
                    <div><FiHardDrive /><span>Size: {formatSize(file.file_size)}</span></div>
                  </div>

                  <div className="deleted-actions">
                    <button className="deleted-restore-btn" onClick={() => restoreFile(file._id)}>
                      <FiRotateCcw /> Restore
                    </button>
                    <button className="deleted-permanent-btn" onClick={() => setDeleteTarget(file)}>
                      <FiTrash2 /> Delete Permanently
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !loading && (
              <div className="deleted-empty-state">
                <div className="deleted-empty-icon"><FiTrash2 /></div>
                <h2>No Deleted Files</h2>
                <p>Deleted files will appear here when you remove them from Uploaded Logs.</p>
              </div>
            )
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="deleted-selected-bar">
            <span>{selectedIds.length} file{selectedIds.length > 1 ? "s" : ""} selected</span>
            <button onClick={() => setDeleteTarget("selected")}>
              <FiTrash2 /> Delete Permanently
            </button>
          </div>
        )}

        {deleteTarget && (
          <div className="deleted-modal-overlay" onClick={() => setDeleteTarget(null)}>
            <div className="deleted-confirm-modal" onClick={(e) => e.stopPropagation()}>
              <button className="deleted-modal-close" onClick={() => setDeleteTarget(null)}><FiX /></button>
              <div className="deleted-confirm-icon"><FiTrash2 /></div>
              <h2>{deleteTarget === "selected" ? "Permanently delete selected files?" : "Permanently delete this file?"}</h2>
              <p>
                {deleteTarget === "selected"
                  ? `You are about to permanently remove ${selectedIds.length} file${selectedIds.length > 1 ? "s" : ""} and their analysis data from the platform.`
                  : "This file and its analysis data will be permanently removed from the platform."}
              </p>
              <div className="deleted-warning"><FiAlertCircle /><span>This action cannot be undone.</span></div>
              <div className="deleted-confirm-actions">
                <button className="deleted-cancel-btn" onClick={() => setDeleteTarget(null)}>Cancel</button>
                <button className="deleted-confirm-delete-btn" onClick={permanentlyDelete}>
                  <FiTrash2 /> Delete Permanently
                </button>
              </div>
            </div>
          </div>
        )}

        {showEmptyTrash && (
          <div className="deleted-modal-overlay" onClick={() => setShowEmptyTrash(false)}>
            <div className="deleted-confirm-modal" onClick={(e) => e.stopPropagation()}>
              <button className="deleted-modal-close" onClick={() => setShowEmptyTrash(false)}><FiX /></button>
              <div className="deleted-confirm-icon"><FiTrash2 /></div>
              <h2>Empty Deleted Files?</h2>
              <p>All deleted files and their analysis data will be permanently removed from the platform.</p>
              <div className="deleted-warning"><FiAlertCircle /><span>This action cannot be undone.</span></div>
              <div className="deleted-confirm-actions">
                <button className="deleted-cancel-btn" onClick={() => setShowEmptyTrash(false)}>Cancel</button>
                <button className="deleted-confirm-delete-btn" onClick={handleEmptyTrash}>
                  <FiTrash2 /> Empty Trash
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Sidebar>
  );
}

export default DeletedFiles;
