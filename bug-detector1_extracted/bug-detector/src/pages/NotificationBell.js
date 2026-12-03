import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaBell, FaTimes, FaUserPlus, FaUsers, FaSignOutAlt, FaUserMinus, FaCheck,
  FaExclamationTriangle, FaStickyNote, FaReply, FaComments, FaMagic,
} from "react-icons/fa";
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  respondToInvite,
  getActiveTeamId,
  setActiveTeamId,
} from "../api";
import "./notificationbell.css";

const POLL_MS = 5000;

const ICON_BY_TYPE = {
  team_invite: <FaUserPlus />,
  team_joined: <FaUsers />,
  invite_declined: <FaTimes />,
  member_removed: <FaUserMinus />,
  member_left: <FaSignOutAlt />,
  team_disbanded: <FaExclamationTriangle />,
  note_created: <FaStickyNote />,
  note_reply: <FaReply />,
  chat_message: <FaComments />,
  ai_fix: <FaMagic />,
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
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function NotificationBell() {
  const navigate = useNavigate();
  const userId = localStorage.getItem("user_id") || "";
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [removingIds, setRemovingIds] = useState(new Set());
  const [busyId, setBusyId] = useState(null);
  const panelRef = useRef(null);

  const poll = () => {
    if (!userId) return;
    getNotifications(userId)
      .then((res) => {
        const list = res.notifications || [];
        setNotifications(list);
        setUnreadCount(res.unread_count || 0);

        // If the project we're currently viewing just got disbanded (or we
        // were removed from it), fall back to Personal automatically.
        const active = getActiveTeamId();
        const kicked = active && list.some(
          (n) =>
            !n.read &&
            (n.type === "team_disbanded" || n.type === "member_removed") &&
            n.data?.team_id === active
        );
        if (kicked) {
          setActiveTeamId("");
          window.location.reload();
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (open && panelRef.current && !panelRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  const dismiss = (id, delay = 260) => {
    setRemovingIds((prev) => new Set(prev).add(id));
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n._id !== id));
      setRemovingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, delay);
  };

  const handleOpen = () => {
    setOpen((v) => !v);
    if (!open && unreadCount > 0) {
      markAllNotificationsRead(userId).then(() => setUnreadCount(0));
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    }
  };

  const handleRespond = async (notif, accept) => {
    const inviteId = notif.data?.invite_id;
    if (!inviteId || busyId) return;
    setBusyId(notif._id);
    await respondToInvite(userId, inviteId, accept);
    setBusyId(null);

    // Whether it succeeded or the invite was already handled elsewhere,
    // this card's job is done — dismiss it either way instead of leaving
    // live buttons sitting on a dead invite.
    dismiss(notif._id);
    markNotificationRead(notif._id);
  };

  const handleClickPlain = (notif) => {
    if (!notif.read) markNotificationRead(notif._id);
    setNotifications((prev) =>
      prev.map((n) => (n._id === notif._id ? { ...n, read: true } : n))
    );
    if (notif.type === "chat_message") {
      setOpen(false);
      navigate("/chat");
    }
  };

  // Once an invite has actually been accepted/declined (checked against the
  // real invite record, not just this notification's read flag), it's no
  // longer actionable — drop it so a stale card never lingers with live
  // Accept/Reject buttons, no matter how many times the poll refetches it
  // or how many duplicate notifications reference the same invite.
  const visibleNotifications = notifications.filter(
    (n) => !(n.type === "team_invite" && n.data?.invite_status && n.data.invite_status !== "pending")
  );

  return (
    <div className="nb-wrap">
      <button className="nb-bell-btn" onClick={handleOpen} aria-label="Notifications">
        <FaBell />
        {unreadCount > 0 && <span className="nb-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>

      <div className={`nb-backdrop ${open ? "nb-backdrop-visible" : ""}`} />

      <div className={`nb-panel ${open ? "nb-panel-open" : ""}`} ref={panelRef}>
        <div className="nb-panel-header">
          <h3>Notifications</h3>
          <button className="nb-close-btn" onClick={() => setOpen(false)}>
            <FaTimes />
          </button>
        </div>

        <div className="nb-list">
          {visibleNotifications.length === 0 ? (
            <div className="nb-empty">
              <FaBell />
              <p>You're all caught up</p>
            </div>
          ) : (
            visibleNotifications.map((n) => (
              <div
                key={n._id}
                className={`nb-item ${!n.read ? "nb-item-unread" : ""} ${
                  removingIds.has(n._id) ? "nb-item-removing" : ""
                }`}
                onClick={() => n.type !== "team_invite" && handleClickPlain(n)}
              >
                <div className={`nb-icon nb-icon-${n.type}`}>
                  {ICON_BY_TYPE[n.type] || <FaBell />}
                </div>
                <div className="nb-item-body">
                  <strong>{n.title}</strong>
                  <p>{n.message}</p>
                  <span className="nb-time">{timeAgo(n.created_at)}</span>

                  {n.type === "team_invite" && n.data?.invite_status === "pending" && (
                    <div className="nb-invite-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="nb-accept-btn"
                        disabled={busyId === n._id}
                        onClick={() => handleRespond(n, true)}
                      >
                        <FaCheck /> Accept
                      </button>
                      <button
                        className="nb-reject-btn"
                        disabled={busyId === n._id}
                        onClick={() => handleRespond(n, false)}
                      >
                        <FaTimes /> Reject
                      </button>
                    </div>
                  )}
                </div>
                {!n.read && <span className="nb-dot" />}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default NotificationBell;
