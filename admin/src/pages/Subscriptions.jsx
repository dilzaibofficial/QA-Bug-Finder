import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiPlus, FiEdit2, FiTrash2, FiCreditCard } from "react-icons/fi";
import {
  getSubscriptions, grantSubscription, updateSubscription, deleteSubscription, getUsers,
} from "../api";
import ConfirmDialog from "../components/ConfirmDialog";
import "../components/Pages.css";

const PLAN_LABEL = { "3m": "3 Months", "6m": "6 Months", "12m": "1 Year" };
const STATUS_BADGE = { active: "badge-green", expired: "badge-gray", cancelled: "badge-red", pending: "badge-amber" };

function Subscriptions() {
  const [subs, setSubs] = useState([]);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [granting, setGranting] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const load = () => {
    setLoading(true);
    getSubscriptions({ status }).then((res) => !res.error && setSubs(res.subscriptions || [])).finally(() => setLoading(false));
  };

  useEffect(load, [status]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2500); };

  const handleDelete = async () => {
    setBusy(true);
    const res = await deleteSubscription(deleteTarget.id);
    setBusy(false);
    if (res.error) { flash(res.error); return; }
    setDeleteTarget(null);
    flash("Subscription removed");
    load();
  };

  return (
    <div>
      <div className="page-toolbar">
        <select className="page-filter-select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
          <option value="cancelled">Cancelled</option>
          <option value="pending">Pending</option>
        </select>
        <div className="page-spacer" />
        <button className="btn btn-primary" onClick={() => setGranting(true)}>
          <FiPlus /> Grant Bug Plus
        </button>
      </div>

      <div className="glass table-card">
        {loading ? (
          <p className="page-loading">Loading subscriptions…</p>
        ) : subs.length === 0 ? (
          <div className="page-empty"><FiCreditCard /><p>No subscriptions found.</p></div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Expires</th>
                  <th>Stripe Session</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence>
                  {subs.map((s, i) => (
                    <motion.tr
                      key={s.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.03, duration: 0.25 }}
                    >
                      <td>
                        <div className="cell-name">{s.user_name}</div>
                        <div className="cell-sub">{s.user_email}</div>
                      </td>
                      <td>{PLAN_LABEL[s.plan] || s.plan}</td>
                      <td className="mono">{s.amount ? `${s.currency} ${s.amount}` : "—"}</td>
                      <td><span className={`badge ${STATUS_BADGE[s.status] || "badge-gray"}`}>{s.status}</span></td>
                      <td className="cell-sub">{s.expires_at ? new Date(s.expires_at).toLocaleDateString() : "—"}</td>
                      <td className="cell-sub mono" style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.stripe_session_id || ""}>
                        {s.stripe_session_id || "manual grant"}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button className="icon-btn" onClick={() => setEditing(s)} title="Edit"><FiEdit2 /></button>
                          <button className="icon-btn danger" onClick={() => setDeleteTarget(s)} title="Remove"><FiTrash2 /></button>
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
        {granting && (
          <GrantModal onClose={() => setGranting(false)} onSaved={() => { setGranting(false); flash("Bug Plus granted"); load(); }} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editing && (
          <EditSubModal sub={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); flash("Subscription updated"); load(); }} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <ConfirmDialog
            title="Remove this subscription?"
            message={`${deleteTarget.user_name}'s ${PLAN_LABEL[deleteTarget.plan] || deleteTarget.plan} subscription record will be permanently removed.`}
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

function GrantModal({ onClose, onSaved }) {
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState([]);
  const [userId, setUserId] = useState("");
  const [plan, setPlan] = useState("3m");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => {
      if (search.trim().length < 2) { setOptions([]); return; }
      getUsers({ search, limit: 8 }).then((res) => !res.error && setOptions(res.users || []));
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!userId) { setError("Pick a user from the search results first"); return; }
    setSaving(true);
    const res = await grantSubscription({ user_id: userId, plan });
    setSaving(false);
    if (res.error) { setError(res.error); return; }
    onSaved();
  };

  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.form
        className="glass-strong modal-card"
        onSubmit={handleSubmit}
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.25 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>Grant Bug Plus</h2>
        <p className="modal-sub">Manually activate a subscription — no payment involved.</p>
        {error && <div className="modal-error">{error}</div>}

        <div className="modal-field">
          <label>Find User</label>
          <input
            className="input"
            placeholder="Search by name or email…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setUserId(""); }}
          />
          {options.length > 0 && !userId && (
            <div style={{ marginTop: 8, border: "1px solid var(--glass-border)", borderRadius: 10, overflow: "hidden" }}>
              {options.map((u) => (
                <div
                  key={u.id}
                  onClick={() => { setUserId(u.id); setSearch(`${u.name} <${u.email}>`); setOptions([]); }}
                  style={{ padding: "9px 12px", fontSize: 13, cursor: "pointer", borderBottom: "1px solid var(--glass-border)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.05)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  {u.name} <span style={{ color: "var(--text-muted)" }}>({u.email})</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-field">
          <label>Plan</label>
          <select className="input" value={plan} onChange={(e) => setPlan(e.target.value)}>
            <option value="3m">3 Months</option>
            <option value="6m">6 Months</option>
            <option value="12m">1 Year</option>
          </select>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Granting…" : "Grant"}</button>
        </div>
      </motion.form>
    </motion.div>
  );
}

function EditSubModal({ sub, onClose, onSaved }) {
  const [status, setStatus] = useState(sub.status);
  const [expiresAt, setExpiresAt] = useState(sub.expires_at ? sub.expires_at.slice(0, 10) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await updateSubscription(sub.id, {
      status,
      expires_at: expiresAt ? new Date(expiresAt).toISOString() : undefined,
    });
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
        <h2>Edit Subscription</h2>
        <p className="modal-sub">{sub.user_name} — {PLAN_LABEL[sub.plan] || sub.plan}</p>
        {error && <div className="modal-error">{error}</div>}

        <div className="modal-field">
          <label>Status</label>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div className="modal-field">
          <label>Expires On</label>
          <input className="input" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </div>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </motion.form>
    </motion.div>
  );
}

export default Subscriptions;
