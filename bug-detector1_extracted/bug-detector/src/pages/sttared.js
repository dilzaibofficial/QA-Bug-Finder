import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
import { getHistory, toggleStar } from "../api";
import "./sttared.css";

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString("en-US", {
    day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  });
}

function FileIcon({ type }) {
  return <div className={`sttared-file-icon sttared-file-${(type || "").toLowerCase()}`}>{type}</div>;
}

function Sttared() {
  const navigate = useNavigate();
  const userId = localStorage.getItem("user_id") || "demo_user";

  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [fileType, setFileType] = useState("All Types");
  const [sortBy, setSortBy] = useState("Recently Starred");

  const load = (silent) => {
    if (!silent) setLoading(true);
    getHistory(userId)
      .then((res) => {
        if (!res.error) setRecords((res.history || []).filter((r) => r.starred));
      })
      .finally(() => !silent && setLoading(false));
  };

  useEffect(() => {
    load(false);
    const id = setInterval(() => load(true), 6000); // real-time refresh
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fileTypes = useMemo(
    () => [...new Set(records.map((r) => r.file_type).filter(Boolean))],
    [records]
  );

  const filtered = useMemo(() => {
    let result = [...records];
    const q = search.trim().toLowerCase();
    if (q) result = result.filter((r) => r.filename?.toLowerCase().includes(q));
    if (fileType !== "All Types") result = result.filter((r) => r.file_type === fileType);

    if (sortBy === "Name") result.sort((a, b) => (a.filename || "").localeCompare(b.filename || ""));
    if (sortBy === "Bugs") result.sort((a, b) => (b.total_bugs || 0) - (a.total_bugs || 0));
    if (sortBy === "Recently Starred") result.sort((a, b) => new Date(b.analyzed_on) - new Date(a.analyzed_on));

    return result;
  }, [records, search, fileType, sortBy]);

  const unstarFile = (id) => {
    toggleStar(id).then((res) => {
      if (res.error) return;
      setRecords((prev) => prev.filter((r) => r._id !== id));
    });
  };

  const openFile = (r) => {
    if (!r.upload_id) return;
    navigate("/file-structure", { state: { file: { name: r.filename, uploadId: r.upload_id } } });
  };

  return (
    <Sidebar>
      <div className="sttared-page">
        <div className="sttared-top">
          <div className="sttared-title-area">
            <div className="sttared-title-icon">★</div>
            <div>
              <h1>Starred Files</h1>
              <p>Quick access to your important files.</p>
            </div>
          </div>

          <div className="sttared-total-card">
            <div className="sttared-total-icon">★</div>
            <div className="sttared-total-content">
              <span>Total Starred Files</span>
              <strong>{records.length}</strong>
            </div>
          </div>
        </div>

        <div className="sttared-filters">
          <div className="sttared-search">
            <span className="sttared-search-icon">⌕</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search starred files..."
            />
          </div>

          <div className="sttared-select-wrap">
            <label>File Type</label>
            <select value={fileType} onChange={(e) => setFileType(e.target.value)}>
              <option>All Types</option>
              {fileTypes.map((t) => (<option key={t}>{t}</option>))}
            </select>
            <span className="sttared-select-arrow">⌄</span>
          </div>

          <div className="sttared-select-wrap">
            <label>Sort By</label>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option>Recently Starred</option>
              <option>Name</option>
              <option>Bugs</option>
            </select>
            <span className="sttared-select-arrow">⌄</span>
          </div>
        </div>

        <div className="sttared-table-card">
          <div className="sttared-table-head">
            <div className="sttared-col-file">File Name</div>
            <div className="sttared-col-type">File Type</div>
            <div className="sttared-col-date">Analyzed On</div>
            <div className="sttared-col-bugs">Total Bugs</div>
            <div className="sttared-col-status">Status</div>
          </div>

          <div className="sttared-table-body">
            {loading && <p style={{ padding: 20, color: "#94a3b8" }}>Loading…</p>}

            {!loading && filtered.length > 0 ? (
              filtered.map((r) => (
                <div className="sttared-table-row" key={r._id}>
                  <div className="sttared-col-file sttared-file-cell">
                    <button
                      type="button"
                      className="sttared-star-button"
                      title="Unstar file"
                      onClick={() => unstarFile(r._id)}
                    >
                      ★
                    </button>
                    <FileIcon type={r.file_type} />
                    <div className="sttared-file-info" onClick={() => openFile(r)} style={{ cursor: "pointer" }}>
                      <strong>{r.filename}</strong>
                      <span>{r.file_path}</span>
                    </div>
                  </div>

                  <div className="sttared-col-type">
                    <span className={`sttared-type-badge sttared-type-${(r.file_type || "").toLowerCase()}`}>
                      {r.file_type}
                    </span>
                  </div>

                  <div className="sttared-col-date">{formatDate(r.analyzed_on)}</div>
                  <div className="sttared-col-bugs">{r.total_bugs}</div>

                  <div className="sttared-col-status">
                    <span className={`sttared-status sttared-${r.status === "completed" ? "completed" : "pending"}`}>
                      {r.status}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              !loading && (
                <div className="sttared-empty">
                  <div className="sttared-empty-star">☆</div>
                  <strong>No starred files</strong>
                  <span>Pin a file from Uploaded Logs to see it here.</span>
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </Sidebar>
  );
}

export default Sttared;
