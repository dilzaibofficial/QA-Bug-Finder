import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiSearch, FiEye, FiTrash2, FiFolder, FiFile } from "react-icons/fi";
import { getUploads, getUploadDetail, deleteUpload } from "../api";
import ConfirmDialog from "../components/ConfirmDialog";
import "../components/Pages.css";

function formatSize(bytes) {
  if (!bytes) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function Files() {
  const [uploads, setUploads] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [viewing, setViewing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const limit = 15;

  const load = () => {
    setLoading(true);
    getUploads({ search, page, limit })
      .then((res) => { if (!res.error) { setUploads(res.uploads || []); setTotal(res.total || 0); } })
      .finally(() => setLoading(false));
  };

  useEffect(load, [page]);

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const id = setTimeout(() => { setPage(1); load(); }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2500); };

  const openView = async (u) => {
    const res = await getUploadDetail(u.id);
    if (!res.error) setViewing(res);
  };

  const handleDelete = async () => {
    setBusy(true);
    const res = await deleteUpload(deleteTarget.id);
    setBusy(false);
    if (res.error) { flash(res.error); return; }
    setDeleteTarget(null);
    flash("File deleted");
    load();
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div>
      <div className="page-toolbar">
        <div className="page-search">
          <FiSearch />
          <input className="input" placeholder="Search by filename…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="glass table-card">
        {loading ? (
          <p className="page-loading">Loading files…</p>
        ) : uploads.length === 0 ? (
          <div className="page-empty"><FiFolder /><p>No files found.</p></div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Owner</th>
                  <th>Project</th>
                  <th>Size</th>
                  <th>Bugs</th>
                  <th>Uploaded</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence>
                  {uploads.map((u, i) => (
                    <motion.tr
                      key={u.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.03, duration: 0.25 }}
                    >
                      <td>
                        <div className="cell-user">
                          <div className="cell-avatar"><FiFile /></div>
                          <div>
                            <div className="cell-name">{u.filename}</div>
                            <div className="cell-sub">{u.file_type}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="cell-name">{u.owner_name}</div>
                        <div className="cell-sub">{u.owner_email}</div>
                      </td>
                      <td>{u.team_name || <span className="cell-sub">Personal</span>}</td>
                      <td>{formatSize(u.file_size)}</td>
                      <td>
                        <span className={`badge ${u.critical_bugs > 0 ? "badge-red" : u.total_bugs > 0 ? "badge-amber" : "badge-green"}`}>
                          {u.total_bugs} bug{u.total_bugs === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td className="cell-sub">{u.upload_date ? new Date(u.upload_date).toLocaleDateString() : "—"}</td>
                      <td>
                        <div className="row-actions">
                          <button className="icon-btn" onClick={() => openView(u)} title="View bugs"><FiEye /></button>
                          <button className="icon-btn danger" onClick={() => setDeleteTarget(u)} title="Delete"><FiTrash2 /></button>
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="pagination">
          <button className="btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
          <span>Page {page} of {totalPages}</span>
          <button className="btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}

      <AnimatePresence>
        {viewing && (
          <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setViewing(null)}>
            <motion.div
              className="glass-strong modal-card"
              style={{ maxWidth: 560 }}
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25 }}
              onClick={(e) => e.stopPropagation()}
            >
              <h2>{viewing.upload.filename}</h2>
              <p className="modal-sub">Uploaded by {viewing.upload.owner_name} ({viewing.upload.owner_email})</p>

              <h3 style={{ fontSize: 13, margin: "16px 0 8px", color: "var(--text-secondary)" }}>
                Bugs found ({viewing.bugs.length})
              </h3>
              {viewing.bugs.length === 0 ? (
                <p style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No bugs detected in this file.</p>
              ) : (
                <div style={{ maxHeight: 320, overflowY: "auto" }}>
                  {viewing.bugs.map((b) => (
                    <div key={b._id} style={{ padding: "10px 0", borderBottom: "1px solid var(--glass-border)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                        <strong style={{ fontSize: 13 }}>{b.bug_id} — {b.type}</strong>
                        <span className={`badge ${b.severity === "Critical" ? "badge-red" : b.severity === "High" ? "badge-amber" : "badge-blue"}`}>
                          {b.severity}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-secondary)" }}>{b.description}</p>
                      <p style={{ margin: "2px 0 0", fontSize: 11.5, color: "var(--text-muted)" }}>{b.file} : line {b.line_number}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="modal-actions">
                <button className="btn" onClick={() => setViewing(null)} style={{ flex: 1 }}>Close</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <ConfirmDialog
            title="Delete this file?"
            message={`"${deleteTarget.filename}" and its analysis will be permanently deleted, including the file on disk.`}
            onConfirm={handleDelete}
            onCancel={() => setDeleteTarget(null)}
            loading={busy}
          />
        )}
      </AnimatePresence>

      {toast && (
        <motion.div className="glass-strong" style={{ position: "fixed", bottom: 24, right: 24, padding: "12px 18px", fontSize: 13.5, zIndex: 2000 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          {toast}
        </motion.div>
      )}
    </div>
  );
}

export default Files;
