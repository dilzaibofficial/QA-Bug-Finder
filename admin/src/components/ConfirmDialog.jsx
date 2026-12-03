import { motion } from "framer-motion";
import { FiAlertTriangle } from "react-icons/fi";

function ConfirmDialog({ title, message, confirmLabel = "Delete", onConfirm, onCancel, loading }) {
  return (
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onCancel}
    >
      <motion.div
        className="glass-strong modal-card"
        style={{ maxWidth: 380, textAlign: "center" }}
        initial={{ opacity: 0, scale: 0.92, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            width: 48, height: 48, borderRadius: 14, margin: "0 auto 14px",
            background: "rgba(239,68,68,0.14)", color: "#f87171",
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22,
          }}
        >
          <FiAlertTriangle />
        </div>
        <h2>{title}</h2>
        <p className="modal-sub">{message}</p>
        <div className="modal-actions">
          <button className="btn" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button className="btn btn-danger" onClick={onConfirm} disabled={loading}>
            {loading ? "Working…" : confirmLabel}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default ConfirmDialog;
