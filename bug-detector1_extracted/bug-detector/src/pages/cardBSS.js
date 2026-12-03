import React, { useEffect, useMemo, useState } from "react";
import { FaCode, FaFileAlt, FaBug } from "react-icons/fa";

import Sidebar from "./Sidebar";
import { getAllBugs } from "../api";
import { onBugsChanged } from "../socket";
import "./cardBSS.css";

const SEVERITY_ORDER = ["Critical", "High", "Medium", "Low"];
const SEVERITY_CLASS = {
  Critical: "critical",
  High: "high",
  Medium: "medium",
  Low: "low",
};
const TYPE_ORDER = ["Crash", "Logical", "Performance", "UI"];
const TYPE_COLOR = {
  Crash: "#f43f56",
  Logical: "#ff9b1a",
  Performance: "#398fe8",
  UI: "#8d4de8",
};

function pct(part, total) {
  return total === 0 ? 0 : Math.round((part / total) * 100);
}

function CardBSS() {
  const [bugs, setBugs] = useState([]);
  const [loading, setLoading] = useState(true);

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

  const total = bugs.length;

  const severityBreakdown = useMemo(() => {
    return SEVERITY_ORDER.map((sev) => ({
      label: sev,
      count: bugs.filter((b) => b.severity === sev).length,
    })).map((s) => ({ ...s, pct: pct(s.count, total) }));
  }, [bugs, total]);

  const typeBreakdown = useMemo(() => {
    return TYPE_ORDER.map((t) => ({
      label: t,
      count: bugs.filter((b) => b.type === t).length,
    })).map((t) => ({ ...t, pct: pct(t.count, total) }));
  }, [bugs, total]);

  const fileData = useMemo(() => {
    const groups = {};
    bugs.forEach((b) => {
      const key = b.upload_filename || "Unknown";
      if (!groups[key]) groups[key] = [];
      groups[key].push(b);
    });

    return Object.entries(groups).map(([name, fileBugs]) => {
      const fTotal = fileBugs.length;
      const sev = SEVERITY_ORDER.reduce((acc, s) => {
        acc[s] = pct(fileBugs.filter((b) => b.severity === s).length, fTotal);
        return acc;
      }, {});
      const type = TYPE_ORDER.reduce((acc, t) => {
        acc[t] = pct(fileBugs.filter((b) => b.type === t).length, fTotal);
        return acc;
      }, {});
      return { name, total: fTotal, sev, type };
    });
  }, [bugs]);

  let typeCursor = 0;
  const donutGradient = typeBreakdown
    .map((t) => {
      const start = typeCursor;
      typeCursor += t.pct;
      return `${TYPE_COLOR[t.label]} ${start}% ${typeCursor}%`;
    })
    .join(", ");

  return (
    <Sidebar>
      <div className="bss-page">
        <div className="bss-page-heading">
          <div className="bss-heading-icon">
            <FaBug />
          </div>
          <div>
            <h1>Bug Status Summary</h1>
            <p>Overview of bug distribution across all uploaded files.</p>
          </div>
        </div>

        {!loading && total === 0 && (
          <p style={{ color: "#64748b" }}>No bugs detected yet. Upload a file to get started.</p>
        )}

        {total > 0 && (
          <>
            <div className="bss-top-cards">
              <div className="bss-card bss-severity-card">
                <h2>Overall Bug Severity</h2>
                <div className="bss-severity-list">
                  {severityBreakdown.map((s) => (
                    <div className="bss-severity-item" key={s.label}>
                      <div className="bss-severity-label">
                        <span className={`bss-dot ${SEVERITY_CLASS[s.label]}`}></span>
                        <span>{s.label}</span>
                        <strong>{s.pct}%</strong>
                      </div>
                      <div className="bss-severity-bar">
                        <div
                          className={`bss-severity-fill ${SEVERITY_CLASS[s.label]}-fill`}
                          style={{ width: `${s.pct}%` }}
                        ></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bss-card bss-types-card">
                <h2>Overall Bug Types</h2>
                <div className="bss-types-content">
                  <div className="bss-donut-area">
                    <div
                      className="bss-donut"
                      style={{ background: `conic-gradient(${donutGradient})` }}
                    >
                      <div className="bss-donut-center">
                        <span>Total Bugs</span>
                        <strong>{total}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="bss-type-legend">
                    {typeBreakdown.map((t) => (
                      <div className="bss-legend-row" key={t.label}>
                        <span className={`bss-legend-dot ${t.label.toLowerCase()}`}></span>
                        <span>{t.label}</span>
                        <strong>{t.pct}%</strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="bss-file-summary-card">
              <div className="bss-file-summary-heading">
                <h2>File-wise Bug Summary</h2>
                <p>Detailed bug distribution for each uploaded file.</p>
              </div>

              <div className="bss-file-table">
                <div className="bss-file-header">
                  <div>File</div>
                  <div>Severity Distribution</div>
                  <div>Bug Type Distribution</div>
                </div>

                {fileData.map((file) => {
                  let cursor = 0;
                  const typeGradient = TYPE_ORDER.map((t) => {
                    const start = cursor;
                    cursor += file.type[t];
                    return `${TYPE_COLOR[t]} ${start}% ${cursor}%`;
                  }).join(", ");

                  return (
                    <div className="bss-file-row" key={file.name}>
                      <div className="bss-file-name">
                        <div className="bss-file-icon">
                          {file.name.endsWith(".zip") ? <FaFileAlt /> : <FaCode />}
                        </div>
                        <span>{file.name}</span>
                      </div>

                      <div className="bss-severity-distribution">
                        <div className="bss-mini-severity-bar">
                          {SEVERITY_ORDER.map((s) => (
                            <span
                              key={s}
                              className={`mini-${s.toLowerCase()}`}
                              style={{ width: `${file.sev[s]}%` }}
                            ></span>
                          ))}
                        </div>
                        <strong>{file.total} bug{file.total > 1 ? "s" : ""}</strong>
                      </div>

                      <div className="bss-file-type-distribution">
                        <div
                          className="bss-mini-donut"
                          style={{ background: `conic-gradient(${typeGradient})` }}
                        ></div>
                        <div className="bss-mini-legend">
                          {TYPE_ORDER.map((t) => (
                            <div key={t}>
                              <span className={`bss-legend-dot ${t.toLowerCase()}`}></span>
                              <span>{t}</span>
                              <strong>{file.type[t]}%</strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </Sidebar>
  );
}

export default CardBSS;
