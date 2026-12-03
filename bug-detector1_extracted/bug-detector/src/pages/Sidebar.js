import { Link, useNavigate, useLocation } from "react-router-dom";
import { useCallback, useEffect, useRef, useState } from "react";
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
  FaChevronRight,
} from "react-icons/fa";
import { getMyInvites, getProfile } from "../api";
import NotificationBell from "./NotificationBell";
import ProjectSwitcher from "./ProjectSwitcher";
import Avatar from "./Avatar";
import VerifiedBadge from "./VerifiedBadge";
import "./sidebar.css";

const CHAT_BASE = process.env.REACT_APP_API_BASE || "http://localhost:5000";
const COLLAPSE_KEY = "sidebar_collapsed";

// The sidebar remounts on every page change, so the profile (avatar / role / Bug Plus) is cached
// for a minute — no flicker and no extra request on each navigation.
let profileCache = null; // { data, at }
const PROFILE_TTL = 60 * 1000;
// Settings dispatches this after saving so the sidebar card updates immediately.
export const PROFILE_EVENT = "bd:profile-updated";

// Pages that keep a sidebar entry highlighted (drill-down screens of that section).
const DASHBOARD_PATHS = ["/dashboard", "/tlu", "/bd", "/cb", "/bss", "/file-structure", "/code-viewer"];
const HISTORY_PATHS = ["/history", "/starred", "/notes", "/deleted"];

const TITLES = {
  "/dashboard": "Dashboard",
  "/upload": "Upload Logs",
  "/reports": "Bug Reports",
  "/history": "History",
  "/settings": "Settings",
  "/tlu": "Total Logs Uploaded",
  "/bd": "Bugs Detected",
  "/cb": "Critical Bugs",
  "/bss": "Bug Status Summary",
  "/file-structure": "File Structure",
  "/code-viewer": "Code Viewer",
  "/team": "Team",
  "/notes": "Notes & Comments",
  "/starred": "Starred Files",
  "/deleted": "Deleted Files",
  "/chat": "Chat",
  "/bug-plus": "Bug Plus",
};

function useMedia(query) {
  const get = () => typeof window !== "undefined" && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

function Sidebar({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname;

  const [pendingInvites, setPendingInvites] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);       // mobile / tablet off-canvas drawer
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1"); // desktop icon rail
  const [profile, setProfile] = useState(profileCache ? profileCache.data : null);

  const isDrawer = useMedia("(max-width: 1024px)");
  const toggleRef = useRef(null);
  const closeRef = useRef(null);

  const userId = localStorage.getItem("user_id");
  const userName = (profile && profile.name) || localStorage.getItem("user_name") || "You";

  // Close the drawer whenever the route changes.
  useEffect(() => { setDrawerOpen(false); }, [path]);

  // Drawer niceties: Esc closes, page behind doesn't scroll, focus moves in and comes back.
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    if (toggleRef.current) toggleRef.current.focus();
  }, []);
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") closeDrawer(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (closeRef.current) closeRef.current.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [drawerOpen, closeDrawer]);
  // If the window grows past the drawer breakpoint while it's open, drop the lock.
  useEffect(() => { if (!isDrawer) setDrawerOpen(false); }, [isDrawer]);

  // Invites + chat unread badges (real-time refresh).
  useEffect(() => {
    if (!userId) return undefined;
    const fetchInvites = () =>
      getMyInvites(userId).then((res) => setPendingInvites((res.invites || []).length)).catch(() => {});
    fetchInvites();
    const id = setInterval(fetchInvites, 6000);
    return () => clearInterval(id);
  }, [userId, path]);

  useEffect(() => {
    if (!userId) return undefined;
    const fetchUnread = () =>
      fetch(`${CHAT_BASE}/api/chat/channels?user_id=${userId}`)
        .then((r) => r.json())
        .then((res) => setChatUnread((res.channels || []).reduce((sum, c) => sum + (c.unread || 0), 0)))
        .catch(() => {});
    fetchUnread();
    const id = setInterval(fetchUnread, 6000);
    return () => clearInterval(id);
  }, [userId, path]);

  // Profile card (avatar, role, Bug Plus status).
  useEffect(() => {
    if (!userId) return undefined;
    if (!profileCache || Date.now() - profileCache.at > PROFILE_TTL) {
      getProfile(userId)
        .then((res) => {
          if (res && !res.error) {
            profileCache = { data: res, at: Date.now() };
            setProfile(res);
          }
        })
        .catch(() => {});
    }
    const onUpdated = (e) => {
      const next = { ...(profileCache ? profileCache.data : {}), ...(e.detail || {}) };
      profileCache = { data: next, at: Date.now() };
      setProfile(next);
    };
    window.addEventListener(PROFILE_EVENT, onUpdated);
    return () => window.removeEventListener(PROFILE_EVENT, onUpdated);
  }, [userId]);

  const toggleMenu = () => {
    if (isDrawer) { setDrawerOpen(true); return; }
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });
  };

  const NAV = [
    { title: "Workspace", items: [
      { to: "/dashboard", label: "Dashboard", icon: <FaTachometerAlt />, active: DASHBOARD_PATHS.includes(path) },
      { to: "/upload",    label: "Upload Logs", icon: <FaUpload />,       active: path === "/upload" },
      { to: "/reports",   label: "Bug Reports", icon: <FaBug />,          active: path === "/reports" },
      // "History" stays highlighted on its own sub-screens (starred / notes / deleted)
      { to: "/history",   label: "History",     icon: <FaHistory />,      active: HISTORY_PATHS.includes(path) },
    ] },
    { title: "Collaborate", items: [
      { to: "/chat", label: "Chat", icon: <FaComments />, active: path === "/chat", badge: chatUnread > 9 ? "9+" : chatUnread || 0, badgeLabel: "unread messages" },
      { to: "/team", label: "Team", icon: <FaUsers />,    active: path === "/team", badge: pendingInvites || 0, badgeLabel: "pending invites" },
    ] },
    { title: "Account", items: [
      { to: "/settings", label: "Settings", icon: <FaCog />,   active: path === "/settings" },
      { to: "/bug-plus", label: "Bug Plus", icon: <FaCrown />, active: path === "/bug-plus", tone: "gold" },
    ] },
  ];

  const verified = Boolean(profile && profile.is_verified);
  const showUpsell = profile !== null && !verified && path !== "/bug-plus";
  // On the drawer the labels are always shown; the icon rail only exists on desktop.
  const rail = collapsed && !isDrawer;

  return (
    <div className={`layout${rail ? " is-collapsed" : ""}`}>

      {/* Dims the page behind the drawer on tablet / mobile */}
      {drawerOpen && <div className="sidebar-backdrop" onClick={closeDrawer} aria-hidden="true" />}

      {/* ── SIDEBAR ── */}
      <aside
        id="app-sidebar"
        className={`sidebar${drawerOpen ? " open" : ""}`}
        aria-label="Main navigation"
        inert={isDrawer && !drawerOpen ? true : undefined}
      >
        <div className="sb-top">
          <Link to="/dashboard" className="logo" aria-label="Bug Detector — go to dashboard">
            <img src="/logo192.png" alt="" className="logo-img" />
            <span>Bug Detector</span>
          </Link>
          <button type="button" className="sb-close" ref={closeRef} onClick={closeDrawer} aria-label="Close menu">
            <FaTimes aria-hidden="true" />
          </button>
        </div>

        <nav className="sb-nav">
          {NAV.map((group) => (
            <div className="sb-group" key={group.title}>
              <div className="sb-sec" aria-hidden="true"><span>{group.title}</span></div>
              <ul className="sb-list">
                {group.items.map((it) => (
                  <li key={it.to}>
                    <Link
                      to={it.to}
                      className={`sb-link${it.tone === "gold" ? " is-gold" : ""}`}
                      aria-current={it.active ? "page" : undefined}
                      title={rail ? it.label : undefined}
                    >
                      <span className="sb-ico" aria-hidden="true">{it.icon}</span>
                      <span className="sb-label">{it.label}</span>
                      {it.badge ? (
                        <span className="sb-badge" aria-label={`${it.badge} ${it.badgeLabel}`}>{it.badge}</span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sb-bottom">
          {showUpsell && (
            <Link to="/bug-plus" className="sb-upsell">
              <span className="sb-upsell-ico" aria-hidden="true"><FaCrown /></span>
              <span className="sb-upsell-text">
                <strong>Go Bug Plus</strong>
                <small>AI Bug Fixer &amp; unlimited projects</small>
              </span>
              <FaChevronRight className="sb-upsell-go" aria-hidden="true" />
            </Link>
          )}

          <Link to="/settings" className="sb-user" title={rail ? `${userName} — Settings` : undefined} aria-label={`${userName} — open settings`}>
            <Avatar name={userName} avatarUrl={profile && profile.avatar_url} size={38} fontSize={14} />
            <span className="sb-user-text">
              <span className="sb-user-name">
                <span>{userName}</span>
                {verified && <VerifiedBadge size={13} />}
              </span>
              <small>{(profile && profile.role) || "QA Engineer"}</small>
            </span>
          </Link>

          <button
            type="button"
            className="sb-logout"
            onClick={() => navigate("/", { replace: true })}
            title={rail ? "Log out" : undefined}
          >
            <FaSignOutAlt aria-hidden="true" />
            <span className="sb-label">Log out</span>
          </button>
        </div>
      </aside>

      {/* ── RIGHT SIDE ── */}
      <div className="main-area">

        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="tb-menu"
              ref={toggleRef}
              onClick={toggleMenu}
              aria-label={isDrawer ? "Open menu" : rail ? "Expand sidebar" : "Collapse sidebar"}
              aria-controls="app-sidebar"
              aria-expanded={isDrawer ? drawerOpen : !rail}
            >
              <FaBars aria-hidden="true" />
            </button>
            <div className="topbar-title">{TITLES[path] || "Dashboard"}</div>
            <ProjectSwitcher />
          </div>
          <div className="topbar-user">
            <button
              type="button"
              className="topbar-icon-btn"
              onClick={() => navigate("/chat", { state: { openChannel: "support" } })}
              title="Help & Support"
              aria-label="Help and support"
            >
              <FaLifeRing aria-hidden="true" />
            </button>
            <NotificationBell />
          </div>
        </header>

        <div className="content">
          {children}
        </div>

      </div>
    </div>
  );
}

export default Sidebar;
