import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { FiBell, FiX, FiLifeBuoy, FiMessageSquare } from "react-icons/fi";
import { getNotifications, markAllNotificationsRead } from "../api";

const POLL_MS = 5000;

const ICON_BY_TYPE = {
  support_message: <FiLifeBuoy />,
  chat_message: <FiMessageSquare />,
};

function timeAgo(iso) {
  if (!iso) return "";
  const diffMs = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diffMs / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function NotificationBell() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);

  const poll = () => {
    getNotifications().then((res) => {
      setNotifications(res.notifications || []);
      setUnreadCount(res.unread_count || 0);
    }).catch(() => {});
  };

  useEffect(() => {
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (open && panelRef.current && !panelRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  const handleOpen = () => {
    setOpen((v) => !v);
    if (!open && unreadCount > 0) {
      markAllNotificationsRead().then(() => setUnreadCount(0));
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    }
  };

  const handleClick = (n) => {
    setOpen(false);
    if (n.type === "support_message" && n.data?.channel_id) {
      navigate("/chat", { state: { channelId: n.data.channel_id } });
    }
  };

  return (
    <div className="nb-wrap" ref={panelRef}>
      <button className="nb-bell-btn" onClick={handleOpen} aria-label="Notifications">
        <FiBell />
        {unreadCount > 0 && (
          <motion.span
            className="nb-badge"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 400, damping: 15 }}
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </motion.span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="glass-strong nb-panel"
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="nb-panel-header">
              <h3>Notifications</h3>
              <button className="icon-btn" onClick={() => setOpen(false)}><FiX /></button>
            </div>

            <div className="nb-list">
              {notifications.length === 0 ? (
                <div className="nb-empty">
                  <FiBell />
                  <p>You're all caught up</p>
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n._id}
                    className={`nb-item ${!n.read ? "unread" : ""}`}
                    onClick={() => handleClick(n)}
                  >
                    <div className="nb-icon">{ICON_BY_TYPE[n.type] || <FiBell />}</div>
                    <div className="nb-item-body">
                      <strong>{n.title}</strong>
                      <p>{n.message}</p>
                      <span className="cell-sub">{timeAgo(n.created_at)}</span>
                    </div>
                    {!n.read && <span className="nb-dot" />}
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default NotificationBell;
