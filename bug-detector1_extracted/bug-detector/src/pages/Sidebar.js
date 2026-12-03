import { useNavigate, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import {
  FaTachometerAlt,
  FaUpload,
  FaBug,
  FaHistory,
  FaUsers,
  FaCog,
  FaSignOutAlt,
  FaComments,
  FaLifeRing,
  FaCrown,
  FaBars,
  FaTimes,
} from "react-icons/fa";
import { getMyInvites } from "../api";
import NotificationBell from "./NotificationBell";
import ProjectSwitcher from "./ProjectSwitcher";
import "./sidebar.css";

const CHAT_BASE = process.env.REACT_APP_API_BASE || "http://localhost:5000";

function Sidebar({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingInvites, setPendingInvites] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Close the mobile/tablet drawer automatically whenever the route changes.
  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const userId = localStorage.getItem("user_id");
    if (!userId) return;
    const fetchInvites = () =>
      getMyInvites(userId)
        .then((res) => setPendingInvites((res.invites || []).length))
        .catch(() => {});

    fetchInvites();
    const id = setInterval(fetchInvites, 6000); // real-time refresh
    return () => clearInterval(id);
  }, [location.pathname]);

  useEffect(() => {
    const userId = localStorage.getItem("user_id");
    if (!userId) return;
    const fetchUnread = () =>
      fetch(`${CHAT_BASE}/api/chat/channels?user_id=${userId}`)
        .then((r) => r.json())
        .then((res) => {
          const total = (res.channels || []).reduce((sum, c) => sum + (c.unread || 0), 0);
          setChatUnread(total);
        })
        .catch(() => {});

    fetchUnread();
    const id = setInterval(fetchUnread, 6000); // real-time refresh
    return () => clearInterval(id);
  }, [location.pathname]);

  /* ✅ ADD THIS */
  const isDashboard =
    location.pathname === "/dashboard" ||
    location.pathname === "/tlu" ||
    location.pathname === "/bd" ||
    location.pathname === "/cb"||
    location.pathname === "/bss" ||
    location.pathname === "/file-structure" ||
    location.pathname === "/code-viewer";

  // History's own 3 cards route into these sub-screens — the sidebar keeps
  // "History" highlighted on all of them, same as the client's design.
  const isHistory =
    location.pathname === "/history" ||
    location.pathname === "/starred" ||
    location.pathname === "/notes" ||
    location.pathname === "/deleted";

  const getTitle = () => {
    switch (location.pathname) {
      case "/dashboard":
        return "Dashboard";
      case "/upload":
        return "Upload Logs";
      case "/reports":
        return "Bug Reports";
      case "/history":
        return "History";
      case "/settings":
        return "Settings";
      case "/tlu":
        return "Total Logs Uploaded";
      case "/bd":
        return "Bugs Detected";
      case "/cb":
        return "Critical Bugs";
        case "/bss":
        return "Bug Status Summary";
      case "/file-structure":
        return "File Structure";
      case "/code-viewer":
        return "Code Viewer";
      case "/team":
        return "Team";
      case "/notes":
        return "Notes & Comments";
      case "/starred":
        return "Starred Files";
      case "/deleted":
        return "Deleted Files";
      case "/chat":
        return "Chat";
      case "/bug-plus":
        return "Bug Plus";
      default:
        return "Dashboard";
    }
  };

  return (
    <div className="layout">

      {/* Dims the page behind the sidebar drawer on tablet/mobile */}
      {sidebarOpen && (
        <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />
      )}

      {/* SIDEBAR */}
      <div className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="sidebar-top-row">
          <div className="logo">
            <img src="/logo192.png" alt="Bug Detector" className="logo-img" />
            <span>Bug Detector</span>
          </div>
          <button
            className="sidebar-close-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
          >
            <FaTimes />
          </button>
        </div>

        <div className="menu-nav">
          <div className={`menu-item ${isDashboard ? "active" : ""}`}
            onClick={() => navigate("/dashboard")}
          >
            <FaTachometerAlt /> Dashboard
          </div>

          <div className={`menu-item ${location.pathname === "/upload" ? "active" : ""}`}
            onClick={() => navigate("/upload")}
          >
            <FaUpload /> Upload Logs
          </div>

          <div className={`menu-item ${location.pathname === "/reports" ? "active" : ""}`}
            onClick={() => navigate("/reports")}
          >
            <FaBug /> Bug Reports
          </div>

          <div className={`menu-item ${isHistory ? "active" : ""}`}
            onClick={() => navigate("/history")}
          >
            <FaHistory /> History
          </div>

          <div
            className={`menu-item ${location.pathname === "/chat" ? "active" : ""}`}
            onClick={() => navigate("/chat")}
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}><FaComments /> Chat</span>
            {chatUnread > 0 && (
              <span className="menu-badge">{chatUnread > 9 ? "9+" : chatUnread}</span>
            )}
          </div>

          <div className={`menu-item ${location.pathname === "/settings" ? "active" : ""}`}
            onClick={() => navigate("/settings")}
          >
            <FaCog /> Settings
          </div>

          <div
            className={`menu-item ${location.pathname === "/team" ? "active" : ""}`}
            onClick={() => navigate("/team")}
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}><FaUsers /> Team</span>
            {pendingInvites > 0 && <span className="menu-badge">{pendingInvites}</span>}
          </div>

          <div
            className={`menu-item menu-item-bugplus ${location.pathname === "/bug-plus" ? "active" : ""}`}
            onClick={() => navigate("/bug-plus")}
          >
            <FaCrown /> Bug Plus
          </div>
        </div>

        <div className="menu-item logout"
          onClick={() => navigate("/", { replace: true })}
        >
          <FaSignOutAlt /> Logout
        </div>
      </div>

      {/* RIGHT SIDE */}
      <div className="main-area">

        {/* TOPBAR */}
        <div className="topbar">
          <div className="topbar-left" style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <button
              className="sidebar-toggle-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <FaBars />
            </button>
            <div className="topbar-title">{getTitle()}</div>
            <ProjectSwitcher />
          </div>
          <div className="topbar-user" style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <button
              className="topbar-icon-btn"
              onClick={() => navigate("/chat", { state: { openChannel: "support" } })}
              title="Help & Support"
            >
              <FaLifeRing />
            </button>
            <NotificationBell />
          </div>
        </div>

        {/* CONTENT */}
        <div className="content">
          {children}
        </div>

      </div>

    </div>
  );
}

export default Sidebar;