import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  FaBug,
  FaFileArchive,
  FaChevronUp,
  FaChevronDown,
  FaExclamationCircle,
  FaShieldAlt,
  FaCode,
  FaSearch,
} from "react-icons/fa";

import Sidebar from "./Sidebar";
import { getAllBugs } from "../api";
import { onBugsChanged } from "../socket";
import "./cardBD.css";

const TYPE_ICON = {
  Crash: <FaShieldAlt />,
  Logical: <FaExclamationCircle />,
  Performance: <FaExclamationCircle />,
  UI: <FaExclamationCircle />,
};

function CardBD() {
  const navigate = useNavigate();
  const [bugs, setBugs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openFiles, setOpenFiles] = useState({});
  const [searchTerm, setSearchTerm] = useState("");
  const [bugTypeFilter, setBugTypeFilter] = useState("All Bug Types");

  useEffect(() => {
    const userId = localStorage.getItem("user_id") || "demo_user";
    const fetchBugs = (silent) =>
      getAllBugs(userId)
        .then((data) => {
          if (!data.error) setBugs(data.bugs || []);
        })
        .finally(() => !silent && setLoading(false));

    fetchBugs(false);
    const id = setInterval(() => fetchBugs(true), 6000); // real-time refresh
    const off = onBugsChanged(() => fetchBugs(true));
    return () => { clearInterval(id); off(); };
  }, []);

  const bugTypes = useMemo(
    () => [...new Set(bugs.map((b) => b.type).filter(Boolean))],
    [bugs]
  );

  const groupedFiles = useMemo(() => {
    const search = searchTerm.toLowerCase().trim();
    const groups = {};

    bugs.forEach((bug) => {
      const matchesSearch =
        !search ||
        bug.upload_filename.toLowerCase().includes(search) ||
        bug.bug_id.toLowerCase().includes(search) ||
        bug.type.toLowerCase().includes(search) ||
        bug.file.toLowerCase().includes(search);

      const matchesType = bugTypeFilter === "All Bug Types" || bug.type === bugTypeFilter;

      if (!matchesSearch || !matchesType) return;

      const key = `${bug.upload_id}:${bug.upload_filename}`;
      if (!groups[key]) {
        groups[key] = { id: key, name: bug.upload_filename, bugs: [] };
      }
      groups[key].bugs.push(bug);
    });

    return Object.values(groups);
  }, [bugs, searchTerm, bugTypeFilter]);

  const toggleFile = (fileId) => {
    setOpenFiles((prev) => ({ ...prev, [fileId]: prev[fileId] === false ? true : false }));
  };

  const getConfidenceClass = (pct) => {
    if (pct >= 90) return "confidence-high";
    if (pct >= 80) return "confidence-medium";
    return "confidence-low";
  };

  const totalBugs = groupedFiles.reduce((sum, f) => sum + f.bugs.length, 0);

  const openInViewer = (bug) => {
    if (!bug.upload_id) return;
    navigate("/code-viewer", {
      state: { file: { name: bug.file, path: bug.file, uploadId: bug.upload_id } },
    });
  };

  return (
    <Sidebar>
      <div className="bd-page">
        <div className="bd-heading-section">
          <div>
            <h1>All Detected Bugs</h1>
            <p>Bugs detected from all files uploaded by you</p>
          </div>

          <div className="bd-total-card">
            <div className="bd-total-icon">
              <FaBug />
            </div>
            <div className="bd-total-info">
              <span>Total Bugs</span>
              <strong>{totalBugs}</strong>
            </div>
          </div>
        </div>

        <div className="bd-search-section">
          <div className="bd-search-box">
            <FaSearch />
            <input
              type="text"
              placeholder="Search by file name, bug ID, or sub file..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="bd-filter-box">
            <select value={bugTypeFilter} onChange={(e) => setBugTypeFilter(e.target.value)}>
              <option>All Bug Types</option>
              {bugTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="bd-files-container">
          {loading && <p style={{ padding: 16 }}>Loading…</p>}

          {!loading && groupedFiles.length === 0 && (
            <p style={{ padding: 16, color: "#64748b" }}>
              No bugs detected yet. Upload a file to get started.
            </p>
          )}

          {groupedFiles.map((file) => (
            <div className="bd-file-card" key={file.id}>
              <div className="bd-file-header" onClick={() => toggleFile(file.id)}>
                <div className="bd-file-left">
                  <div className="bd-file-icon">
                    <FaFileArchive />
                  </div>
                  <div className="bd-file-name-area">
                    <strong>{file.name}</strong>
                  </div>
                </div>

                <div className="bd-file-right">
                  <span className="bd-file-bug-count">
                    {file.bugs.length} {file.bugs.length === 1 ? "Bug" : "Bugs"}
                  </span>
                  <button
                    className="bd-expand-button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFile(file.id);
                    }}
                  >
                    {openFiles[file.id] === false ? <FaChevronDown /> : <FaChevronUp />}
                  </button>
                </div>
              </div>

              {openFiles[file.id] !== false && (
                <div className="bd-table-wrapper">
                  <div className="bd-table-header">
                    <div>Bug ID</div>
                    <div>Bug Type</div>
                    <div>File</div>
                    <div>Line Number</div>
                    <div>Confidence</div>
                    <div></div>
                  </div>

                  {file.bugs.map((bug) => {
                    const confidence = Math.round((bug.defect_probability || 0) * 100);
                    return (
                      <div
                        className="bd-bug-row"
                        key={bug._id}
                        onClick={() => openInViewer(bug)}
                        style={{ cursor: bug.upload_id ? "pointer" : "default" }}
                      >
                        <div className="bd-bug-id">{bug.bug_id}</div>
                        <div>
                          <span className={`bd-bug-type ${bug.type?.toLowerCase()}`}>
                            {TYPE_ICON[bug.type] || <FaBug />}
                            {bug.type}
                          </span>
                        </div>
                        <div className="bd-sub-file">
                          <FaCode />
                          <span>{bug.file}</span>
                        </div>
                        <div className="bd-line-number">{bug.line_number}</div>
                        <div className="bd-confidence">
                          <span className="bd-confidence-number">{confidence}%</span>
                          <div className="bd-confidence-track">
                            <div
                              className={`bd-confidence-fill ${getConfidenceClass(confidence)}`}
                              style={{ width: `${confidence}%` }}
                            ></div>
                          </div>
                        </div>
                        <div className="bd-row-arrow">
                          <span>›</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </Sidebar>
  );
}

export default CardBD;
