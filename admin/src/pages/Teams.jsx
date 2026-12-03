import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiSearch, FiEye, FiEdit2, FiTrash2, FiBriefcase } from "react-icons/fi";
import { getTeams, getTeam, updateTeam, deleteTeam, getAvatarFullUrl } from "../api";
import ConfirmDialog from "../components/ConfirmDialog";
import "../components/Pages.css";

function Teams() {
  const [teams, setTeams] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const load = () => {
    getTeams({ search }).then((res) => !res.error && setTeams(res.teams || [])).finally(() => setLoading(false));
  };

  useEffect(() => {
    const id = setTimeout(load, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2500); };

  const openView = async (t) => {
    const res = await getTeam(t.id);
    if (!res.error) setViewing(res.team);
  };

  const handleDisband = async () => {
    setBusy(true);
    const res = await deleteTeam(deleteTarget.id);
    setBusy(false);
    if (res.error) { flash(res.error); return; }
    setDeleteTarget(null);
    flash("Project disbanded");
    load();
  };

  return (
    <div>
      <div className="page-toolbar">
        <div className="page-search">
          <FiSearch />
          <input className="input" placeholder="Search projects…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="glass table-card">
        {loading ? (
          <p className="page-loading">Loading projects…</p>
        ) : teams.length === 0 ? (
          <div className="page-empty"><FiBriefcase /><p>No projects found.</p></div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Owner</th>
                  <th>Members</th>
                  <th>Uploads</th>
                  <th>Created</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence>
                  {teams.map((t, i) => (
                    <motion.tr
                      key={t.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.03, duration: 0.25 }}
                    >
                      <td className="cell-name">{t.name}</td>
                      <td>{t.owner_name}</td>
                      <td>{t.member_count}</td>
                      <td>{t.upload_count}</td>
                      <td className="cell-sub">{t.created_at ? new Date(t.created_at).toLocaleDateString() : "—"}</td>
                      <td>
                        <div className="row-actions">
                          <button className="icon-btn" onClick={() => openView(t)} title="View members"><FiEye /></button>
                          <button className="icon-btn" onClick={() => setEditing(t)} title="Rename"><FiEdit2 /></button>
                          <button className="icon-btn danger" onClick={() => setDeleteTarget(t)} title="Disband"><FiTrash2 /></button>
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

      <AnimatePresence>
        {viewing && (
          <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setViewing(null)}>
            <motion.div
              className="glass-strong modal-card"
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25 }}
              onClick={(e) => e.stopPropagation()}
            >
              <h2>{viewing.name}</h2>
              <p className="modal-sub">{viewing.members.length} member{viewing.members.length === 1 ? "" : "s"} · {viewing.upload_count} uploads</p>
              {viewing.members.map((m) => (
                <div key={m.id} className="cell-user" style={{ padding: "10px 0", borderBottom: "1px solid var(--glass-border)" }}>
                  <div className="cell-avatar">
                    {m.avatar_url ? <img src={getAvatarFullUrl(m.avatar_url)} alt={m.name} /> : m.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="cell-name">{m.name}</div>
                    <div className="cell-sub">{m.email}</div>
                  </div>
                  <span className={`badge ${m.role === "owner" ? "badge-amber" : "badge-gray"}`}>{m.role}</span>
                </div>
              ))}
              <div className="modal-actions">
                <button className="btn" onClick={() => setViewing(null)} style={{ flex: 1 }}>Close</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editing && (
          <RenameModal
            team={editing}
            onClose={() => setEditing(null)}
            onSaved={() => { setEditing(null); flash("Project renamed"); load(); }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <ConfirmDialog
            title="Disband this project?"
            message={`"${deleteTarget.name}" will be disbanded. Every member's files revert to their personal account — nothing is deleted.`}
            confirmLabel="Disband"
            onConfirm={handleDisband}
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

function RenameModal({ team, onClose, onSaved }) {
  const [name, setName] = useState(team.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await updateTeam(team.id, { name });
    setSaving(false);
    if (res.error) { setError(res.error); return; }
    onSaved();
  };

  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.form
        className="glass-strong modal-card"
        style={{ maxWidth: 380 }}
        onSubmit={handleSubmit}
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.25 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>Rename Project</h2>
        {error && <div className="modal-error">{error}</div>}
        <div className="modal-field">
          <label>Project Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </motion.form>
    </motion.div>
  );
}

export default Teams;
