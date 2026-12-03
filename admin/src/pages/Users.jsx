import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiSearch, FiPlus, FiEye, FiEdit2, FiTrash2, FiUsers, FiShield, FiCheckCircle,
} from "react-icons/fi";
import {
  getUsers, getUser, createUser, updateUser, deleteUser, getAvatarFullUrl,
} from "../api";
import ConfirmDialog from "../components/ConfirmDialog";
import "../components/Pages.css";

const rowVariants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0 },
};

function Avatar({ name, avatarUrl }) {
  if (avatarUrl) return <img src={getAvatarFullUrl(avatarUrl)} alt={name} />;
  return (name || "?").slice(0, 1).toUpperCase();
}

function Users() {
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState(null); // user object or "new"
  const [viewing, setViewing] = useState(null); // detail payload
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const limit = 12;

  const load = () => {
    setLoading(true);
    getUsers({ search, page, limit })
      .then((res) => {
        if (!res.error) {
          setUsers(res.users || []);
          setTotal(res.total || 0);
        }
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const id = setTimeout(() => {
      setPage(1);
      load();
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2500);
  };

  const openView = async (u) => {
    const res = await getUser(u.id);
    if (!res.error) setViewing(res);
  };

  const handleDelete = async () => {
    setBusy(true);
    const res = await deleteUser(deleteTarget.id);
    setBusy(false);
    if (res.error) {
      flash(res.error);
      return;
    }
    setDeleteTarget(null);
    flash("User deleted");
    load();
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div>
      <div className="page-toolbar">
        <div className="page-search">
          <FiSearch />
          <input
            className="input"
            placeholder="Search by name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="page-spacer" />
        <button className="btn btn-primary" onClick={() => setEditing("new")}>
          <FiPlus /> Add User
        </button>
      </div>

      <div className="glass table-card">
        {loading ? (
          <p className="page-loading">Loading users…</p>
        ) : users.length === 0 ? (
          <div className="page-empty">
            <FiUsers />
            <p>No users found.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Teams</th>
                  <th>Uploads</th>
                  <th>Joined</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence>
                  {users.map((u, i) => (
                    <motion.tr
                      key={u.id}
                      variants={rowVariants}
                      initial="hidden"
                      animate="show"
                      transition={{ delay: i * 0.03, duration: 0.25 }}
                    >
                      <td>
                        <div className="cell-user">
                          <div className="cell-avatar">
                            <Avatar name={u.name} avatarUrl={u.avatar_url} />
                          </div>
                          <div>
                            <div className="cell-name">{u.name}</div>
                            <div className="cell-sub">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>{u.role}</td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {u.is_admin && (
                            <span className="badge badge-blue">
                              <FiShield /> Admin
                            </span>
                          )}
                          {u.is_verified && (
                            <span className="badge badge-green">
                              <FiCheckCircle /> Bug Plus
                            </span>
                          )}
                          {!u.is_admin && !u.is_verified && <span className="badge badge-gray">Free</span>}
                        </div>
                      </td>
                      <td>{u.team_count}</td>
                      <td>{u.upload_count}</td>
                      <td className="cell-sub">{u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}</td>
                      <td>
                        <div className="row-actions">
                          <button className="icon-btn" onClick={() => openView(u)} title="View details">
                            <FiEye />
                          </button>
                          <button className="icon-btn" onClick={() => setEditing(u)} title="Edit">
                            <FiEdit2 />
                          </button>
                          <button className="icon-btn danger" onClick={() => setDeleteTarget(u)} title="Delete">
                            <FiTrash2 />
                          </button>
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
          <button className="btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Prev
          </button>
          <span>Page {page} of {totalPages}</span>
          <button className="btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      )}

      <AnimatePresence>
        {editing && (
          <UserFormModal
            user={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={(msg) => {
              setEditing(null);
              flash(msg);
              load();
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {viewing && <UserDetailModal data={viewing} onClose={() => setViewing(null)} />}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <ConfirmDialog
            title="Delete this user?"
            message={`${deleteTarget.name} (${deleteTarget.email}) will be permanently removed, along with their personal uploads and history.`}
            onConfirm={handleDelete}
            onCancel={() => setDeleteTarget(null)}
            loading={busy}
          />
        )}
      </AnimatePresence>

      {toast && (
        <motion.div className="glass-strong" style={toastStyle} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          {toast}
        </motion.div>
      )}
    </div>
  );
}

const toastStyle = {
  position: "fixed", bottom: 24, right: 24, padding: "12px 18px",
  fontSize: 13.5, zIndex: 2000,
};

function UserFormModal({ user, onClose, onSaved }) {
  const isNew = !user;
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [role, setRole] = useState(user?.role || "QA Engineer");
  const [password, setPassword] = useState("");
  const [isAdmin, setIsAdmin] = useState(user?.is_admin || false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    const res = isNew
      ? await createUser({ name, email, password, role, is_admin: isAdmin })
      : await updateUser(user.id, { name, email, role, is_admin: isAdmin, ...(password ? { password } : {}) });
    setSaving(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    onSaved(isNew ? "User created" : "User updated");
  };

  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.form
        className="glass-strong modal-card"
        onSubmit={handleSubmit}
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{isNew ? "Add User" : "Edit User"}</h2>
        <p className="modal-sub">{isNew ? "Create a new account manually." : `Editing ${user.email}`}</p>

        {error && <div className="modal-error">{error}</div>}

        <div className="modal-field">
          <label>Full Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="modal-field">
          <label>Email</label>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="modal-field">
          <label>Role</label>
          <input className="input" value={role} onChange={(e) => setRole(e.target.value)} />
        </div>
        <div className="modal-field">
          <label>{isNew ? "Password" : "New Password (optional)"}</label>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isNew ? "" : "Leave blank to keep current password"}
            required={isNew}
          />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
          <input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />
          Grant admin access
        </label>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Saving…" : isNew ? "Create" : "Save Changes"}
          </button>
        </div>
      </motion.form>
    </motion.div>
  );
}

function UserDetailModal({ data, onClose }) {
  const { user, teams, subscriptions } = data;
  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        className="glass-strong modal-card"
        style={{ maxWidth: 520 }}
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{user.name}</h2>
        <p className="modal-sub">{user.email}</p>

        <div className="detail-grid">
          <div className="detail-item"><div className="label">Role</div><div className="value">{user.role}</div></div>
          <div className="detail-item"><div className="label">Admin</div><div className="value">{user.is_admin ? "Yes" : "No"}</div></div>
          <div className="detail-item"><div className="label">Bug Plus</div><div className="value">{user.is_verified ? "Active" : "Free"}</div></div>
          <div className="detail-item"><div className="label">Joined</div><div className="value">{user.created_at ? new Date(user.created_at).toLocaleDateString() : "—"}</div></div>
        </div>

        <h3 style={{ fontSize: 13, margin: "18px 0 8px", color: "var(--text-secondary)" }}>Teams ({teams.length})</h3>
        {teams.length === 0 ? (
          <p style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No team memberships.</p>
        ) : (
          teams.map((t) => (
            <div key={t.id} style={{ fontSize: 13, padding: "6px 0", display: "flex", justifyContent: "space-between" }}>
              <span>{t.name}</span>
              <span className="badge badge-gray">{t.role}</span>
            </div>
          ))
        )}

        <h3 style={{ fontSize: 13, margin: "18px 0 8px", color: "var(--text-secondary)" }}>Subscriptions ({subscriptions.length})</h3>
        {subscriptions.length === 0 ? (
          <p style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No subscription history.</p>
        ) : (
          subscriptions.map((s) => (
            <div key={s._id} style={{ fontSize: 13, padding: "6px 0", display: "flex", justifyContent: "space-between" }}>
              <span>{s.plan} — {s.currency}{s.amount}</span>
              <span className={`badge ${s.status === "active" ? "badge-green" : "badge-gray"}`}>{s.status}</span>
            </div>
          ))
        )}

        <div className="modal-actions">
          <button className="btn" onClick={onClose} style={{ flex: 1 }}>Close</button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default Users;
