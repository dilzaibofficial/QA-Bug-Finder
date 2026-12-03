import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FaExclamationCircle, FaBug, FaTimes } from "react-icons/fa";
import Sidebar from "./Sidebar";
import { getAllBugs, updateBugStatus } from "../api";
import { onBugsChanged } from "../socket";
import "./cardCB.css";

const STATUS_OPTIONS = ["Open", "In Progress", "Fixed", "Reopened", "Close"];

function CardCB() {
  const navigate = useNavigate();
  const [bugs, setBugs] = useState([]);
  const [loading, setLoading] = useState(true);

  const [bugType, setBugType] = useState("All Types");
  const [status, setStatus] = useState("All Statuses");
  const [assignee, setAssignee] = useState("All Assignees");
  const [confidence, setConfidence] = useState("All");

  useEffect(() => {
    const userId = localStorage.getItem("user_id") || "demo_user";
    const fetchBugs = (silent) =>
      getAllBugs(userId, { severity: "Critical" })
        .then((data) => {
          if (!data.error) setBugs(data.bugs || []);
        })
        .finally(() => !silent && setLoading(false));

    fetchBugs(false);
    const id = setInterval(() => fetchBugs(true), 6000); // real-time refresh
    const off = onBugsChanged(() => fetchBugs(true));
    return () => { clearInterval(id); off(); };
  }, []);

  const bugTypes = useMemo(() => [...new Set(bugs.map((b) => b.type).filter(Boolean))], [bugs]);
  const statuses = useMemo(() => [...new Set(bugs.map((b) => b.status).filter(Boolean))], [bugs]);
  const assignees = useMemo(
    () => [...new Set(bugs.map((b) => b.assigned_to).filter(Boolean))],
    [bugs]
  );

  const filteredBugs = useMemo(() => {
    return bugs.filter((bug) => {
      const typeMatch = bugType === "All Types" || bug.type === bugType;
      const statusMatch = status === "All Statuses" || bug.status === status;
      const assigneeMatch = assignee === "All Assignees" || bug.assigned_to === assignee;

      const pct = Math.round((bug.defect_probability || 0) * 100);
      let confidenceMatch = true;
      if (confidence === "90%+") confidenceMatch = pct >= 90;
      if (confidence === "80% - 89%") confidenceMatch = pct >= 80 && pct <= 89;

      return typeMatch && statusMatch && assigneeMatch && confidenceMatch;
    });
  }, [bugs, bugType, status, assignee, confidence]);

  const clearFilters = () => {
    setBugType("All Types");
    setStatus("All Statuses");
    setAssignee("All Assignees");
    setConfidence("All");
  };

  const getTypeClass = (type) => {
    if (type === "Crash") return "cb-type-crash";
    if (type === "Logical") return "cb-type-logical";
    return "cb-type-performance";
  };

  const getStatusClass = (bugStatus) => {
    if (bugStatus === "Open") return "cb-status-open";
    if (bugStatus === "In Progress") return "cb-status-progress";
    if (bugStatus === "Reopened") return "cb-status-reopened";
    return "cb-status-fixed";
  };

  const openInViewer = (bug) => {
    if (!bug.upload_id) return;
    navigate("/code-viewer", {
      state: { file: { name: bug.file, path: bug.file, uploadId: bug.upload_id } },
    });
  };

  const changeStatus = (bug, newStatus) => {
    if (newStatus === bug.status) return;
    updateBugStatus(bug._id, newStatus).then((res) => {
      if (res.error) return;
      setBugs((prev) => prev.map((b) => (b._id === bug._id ? { ...b, status: newStatus } : b)));
    });
  };

  return (
    <Sidebar>
      <div className="cb-page">
        <div className="cb-title-section">
          <div className="cb-title-icon">
            <FaExclamationCircle />
          </div>
          <div>
            <h1>Critical Bugs</h1>
            <p>Only critical severity bugs are shown here.</p>
          </div>
        </div>

        <div className="cb-filter-card">
          <div className="cb-filter-item">
            <label>Bug Type</label>
            <select value={bugType} onChange={(e) => setBugType(e.target.value)}>
              <option>All Types</option>
              {bugTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="cb-filter-item">
            <label>Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option>All Statuses</option>
              {statuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="cb-filter-item">
            <label>Assignee</label>
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option>All Assignees</option>
              {assignees.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </div>

          <div className="cb-filter-item">
            <label>Confidence</label>
            <select value={confidence} onChange={(e) => setConfidence(e.target.value)}>
              <option>All</option>
              <option>90%+</option>
              <option>80% - 89%</option>
            </select>
          </div>

          <button className="cb-clear-button" onClick={clearFilters}>
            Clear Filters
          </button>
        </div>

        <div className="cb-table-card">
          <div className="cb-table-header">
            <div>Bug ID</div>
            <div>Bug Type</div>
            <div>File</div>
            <div>Line No.</div>
            <div>Description</div>
            <div>AI Reason</div>
            <div>Suggested Fix</div>
            <div>Assign To</div>
            <div>Status</div>
            <div>Confidence</div>
          </div>

          <div className="cb-table-body">
            {filteredBugs.map((bug) => (
              <div
                className="cb-table-row"
                key={bug._id}
                onClick={() => openInViewer(bug)}
                style={{ cursor: bug.upload_id ? "pointer" : "default" }}
              >
                <div className="cb-bug-id">{bug.bug_id}</div>
                <div>
                  <span className={`cb-type-badge ${getTypeClass(bug.type)}`}>
                    <FaBug />
                    {bug.type}
                  </span>
                </div>
                <div className="cb-file">{bug.upload_filename}</div>
                <div className="cb-sub-file">{bug.file}</div>
                <div className="cb-line">{bug.line_number}</div>
                <div className="cb-description">{bug.description}</div>
                <div className="cb-ai-reason">{bug.ai_reason}</div>
                <div className="cb-suggested-fix">{bug.suggested_fix}</div>
                <div className="cb-assignee">{bug.assigned_to}</div>
                <div onClick={(e) => e.stopPropagation()}>
                  <select
                    className={`cb-status-badge cb-status-select ${getStatusClass(bug.status)}`}
                    value={bug.status}
                    onChange={(e) => changeStatus(bug, e.target.value)}
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="cb-confidence">
                  {Math.round((bug.defect_probability || 0) * 100)}%
                </div>
              </div>
            ))}
          </div>

          {!loading && filteredBugs.length === 0 && (
            <div className="cb-empty-state">
              <FaTimes />
              <span>No critical bugs found.</span>
            </div>
          )}
        </div>
      </div>
    </Sidebar>
  );
}

export default CardCB;
