import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiGrid, FiUsers, FiBriefcase, FiCreditCard, FiMessageSquare, FiFolder,
  FiLogOut, FiShield, FiMenu, FiX,
} from "react-icons/fi";
import { clearAdminSession, getAdminName, getAdminAvatar, getAvatarFullUrl } from "../api";
import NotificationBell from "./NotificationBell";
import "./Layout.css";

const NAV = [
  { to: "/", label: "Dashboard", icon: <FiGrid />, end: true },
  { to: "/users", label: "Users", icon: <FiUsers /> },
  { to: "/teams", label: "Teams & Projects", icon: <FiBriefcase /> },
  { to: "/subscriptions", label: "Bug Plus & Payments", icon: <FiCreditCard /> },
  { to: "/chat", label: "Chat Moderation", icon: <FiMessageSquare /> },
  { to: "/files", label: "Files & Analyses", icon: <FiFolder /> },
];

const PAGE_TITLES = {
  "/": "Dashboard",
  "/users": "Users",
  "/teams": "Teams & Projects",
  "/subscriptions": "Bug Plus & Payments",
  "/chat": "Chat Moderation",
  "/files": "Files & Analyses",
};

function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const avatar = getAdminAvatar();
  const name = getAdminName();

  const title = PAGE_TITLES[location.pathname] || "Admin";
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  const handleLogout = () => {
    clearAdminSession();
    navigate("/login", { replace: true });
  };

  return (
    <div className="admin-layout">
      {sidebarOpen && <div className="admin-sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}

      <aside className={`admin-sidebar glass-strong ${sidebarOpen ? "open" : ""}`}>
        <div className="admin-brand">
          <div className="admin-brand-icon">
            <FiShield />
          </div>
          <div>
            <div className="admin-brand-title">Bug Detector</div>
            <div className="admin-brand-sub">Admin Console</div>
          </div>
          <button className="admin-sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu">
            <FiX />
          </button>
        </div>

        <nav className="admin-nav">
          {NAV.map((item, i) => (
            <motion.div
              key={item.to}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.04 * i, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            >
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) => `admin-nav-item ${isActive ? "active" : ""}`}
              >
                <span className="admin-nav-icon">{item.icon}</span>
                {item.label}
              </NavLink>
            </motion.div>
          ))}
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-profile">
            <div className="admin-profile-avatar">
              {avatar ? <img src={getAvatarFullUrl(avatar)} alt={name} /> : name.slice(0, 1).toUpperCase()}
            </div>
            <div className="admin-profile-info">
              <div className="admin-profile-name">{name}</div>
              <div className="admin-profile-role">Administrator</div>
            </div>
          </div>
          <button className="admin-logout-btn" onClick={handleLogout} title="Log out">
            <FiLogOut />
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar glass">
          <button className="admin-menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
            <FiMenu />
          </button>
          <h1>{title}</h1>
          <div className="admin-topbar-right">
            <NotificationBell />
          </div>
        </header>

        <main className="admin-content">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

export default Layout;
