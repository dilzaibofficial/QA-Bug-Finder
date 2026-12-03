import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaUserPlus, FaCheck, FaTimes, FaFileAlt, FaPalette, FaHdd, FaShieldAlt, FaFileContract,
  FaSun, FaMoon,
} from "react-icons/fa";
import Sidebar from "./Sidebar";
import VerifiedBadge from "./VerifiedBadge";
import Avatar from "./Avatar";
import {
  getProfile, updateProfile, updatePassword, getClaudeMode, setClaudeMode,
  getMyInvites, respondToInvite, getFileSupport, getLegal, uploadAvatar,
  getThemePref, setThemePref,
} from "../api";
import { applyTheme, getStoredTheme } from "../theme";
import "./setting.css";
import "./team.css"; // reuses the .team-upgrade-* overlay styles

const TABS = [
  { key: "profile",  label: "Profile" },
  { key: "requests", label: "Team Requests" },
  { key: "prefs",    label: "All Preferences" },
  { key: "files",    label: "File Settings" },
  { key: "theme",    label: "Theme" },
];

const EXT_LABELS = {
  ".zip": "ZIP Archive", ".java": "Java", ".py": "Python", ".js": "JavaScript",
  ".ts": "TypeScript", ".log": "Log File", ".txt": "Plain Text", ".cpp": "C++",
  ".c": "C", ".cs": "C#",
};

function Settings() {
  const navigate = useNavigate();
  const userId = localStorage.getItem("user_id") || "";

  const [activeTab, setActiveTab] = useState("profile");
  const [isVerified, setIsVerified] = useState(false);
  const [upgradePrompt, setUpgradePrompt] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef(null);

  const [invites, setInvites] = useState([]);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [respondingId, setRespondingId] = useState(null);

  const [name, setName]   = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole]   = useState("QA Engineer");

  const [curPass, setCurPass]     = useState("");
  const [newPass, setNewPass]     = useState("");
  const [confirmPass, setConfirm] = useState("");

  const [profileMsg, setProfileMsg] = useState("");
  const [passMsg, setPassMsg]       = useState("");
  const [profileOk, setProfileOk]   = useState(true);
  const [passOk, setPassOk]         = useState(true);

  const [claudeMode, setClaudeModeState] = useState(false);
  const [claudeMsg, setClaudeMsg]        = useState("");
  const [claudeSaving, setClaudeSaving]  = useState(false);

  const [fileSupport, setFileSupport] = useState(null);
  const [legal, setLegal] = useState(null);
  const [legalDoc, setLegalDoc] = useState("terms"); // "terms" | "privacy"

  const [themeChoice, setThemeChoice] = useState(getStoredTheme());
  const [themeSaving, setThemeSaving] = useState(false);
  const [themeMsg, setThemeMsg] = useState("");
  const [themeOk, setThemeOk] = useState(true);

  useEffect(() => {
    if (!userId) return;
    getProfile(userId).then((res) => {
      if (!res.error) {
        setName(res.name || "");
        setEmail(res.email || "");
        setRole(res.role || "QA Engineer");
        setIsVerified(!!res.is_verified);
        setAvatarUrl(res.avatar_url || "");
      }
    });
    getClaudeMode(userId).then((res) => {
      setClaudeModeState(res.claude_mode || false);
      localStorage.setItem("claude_mode", res.claude_mode ? "true" : "false");
    });
    getThemePref(userId).then((res) => {
      if (!res.error) setThemeChoice(applyTheme(res.theme));
    });
  }, [userId]);

  const loadInvites = () => {
    if (!userId) return;
    setInvitesLoading(true);
    getMyInvites(userId)
      .then((res) => setInvites(res.invites || []))
      .finally(() => setInvitesLoading(false));
  };

  useEffect(() => {
    if (activeTab === "requests") loadInvites();
    if (activeTab === "files" && !fileSupport) {
      getFileSupport().then((res) => !res.error && setFileSupport(res));
    }
    if (activeTab === "prefs" && !legal) {
      getLegal().then((res) => !res.error && setLegal(res));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, userId]);

  const handleRespond = async (inviteId, accept) => {
    setRespondingId(inviteId);
    const res = await respondToInvite(userId, inviteId, accept);
    setRespondingId(null);
    if (!res.error) {
      setInvites((prev) => prev.filter((i) => i._id !== inviteId));
    }
  };

  const saveProfile = async () => {
    const res = await updateProfile(userId, { name, email, role });
    setProfileOk(!res.error);
    setProfileMsg(res.error || res.message || "Profile updated");
    setTimeout(() => setProfileMsg(""), 3000);
  };

  const savePassword = async () => {
    if (newPass !== confirmPass) {
      setPassOk(false);
      setPassMsg("New passwords do not match");
      return;
    }
    if (newPass.length < 6) {
      setPassOk(false);
      setPassMsg("Password must be at least 6 characters");
      return;
    }
    const res = await updatePassword(userId, curPass, newPass);
    setPassOk(!res.error);
    setPassMsg(res.error || res.message || "Password updated");
    if (!res.error) { setCurPass(""); setNewPass(""); setConfirm(""); }
    setTimeout(() => setPassMsg(""), 3000);
  };

  const toggleClaude = async (val) => {
    if (val && !isVerified) {
      setUpgradePrompt(true);
      setTimeout(() => navigate("/bug-plus", { state: { reason: "claude_ai" } }), 1400);
      return;
    }
    setClaudeSaving(true);
    setClaudeModeState(val);
    localStorage.setItem("claude_mode", val ? "true" : "false");
    const res = await setClaudeMode(userId, val);
    setClaudeSaving(false);
    if (res.upgrade_required) {
      setClaudeModeState(false);
      localStorage.setItem("claude_mode", "false");
      setUpgradePrompt(true);
      setTimeout(() => navigate("/bug-plus", { state: { reason: "claude_ai" } }), 1400);
      return;
    }
    setClaudeMsg(res.error || (val ? "Claude AI mode enabled — next upload will use Claude for enhanced analysis." : "Switched to Simple ML mode."));
    setTimeout(() => setClaudeMsg(""), 4000);
  };

  const chooseTheme = async (value) => {
    if (value === themeChoice || themeSaving) return;
    const previous = themeChoice;
    applyTheme(value);
    setThemeChoice(value);
    setThemeSaving(true);
    const res = await setThemePref(userId, value);
    setThemeSaving(false);
    if (res.error) {
      applyTheme(previous);
      setThemeChoice(previous);
      setThemeOk(false);
      setThemeMsg(res.error);
      setTimeout(() => setThemeMsg(""), 3000);
    }
  };

  const handleAvatarFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setAvatarUploading(true);
    const res = await uploadAvatar(userId, file);
    setAvatarUploading(false);
    if (!res.error) {
      setAvatarUrl(res.avatar_url || "");
    } else {
      setProfileOk(false);
      setProfileMsg(res.error);
      setTimeout(() => setProfileMsg(""), 3000);
    }
  };

  return (
    <Sidebar>
      <div className="settings-container">
        <h2 className="settings-title">Settings</h2>

        <div className="settings-tabs">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`settings-tab ${activeTab === tab.key ? "active-tab" : ""}`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
              {tab.key === "requests" && invites.length > 0 && (
                <span className="settings-tab-badge">{invites.length}</span>
              )}
            </button>
          ))}
        </div>

        {activeTab === "requests" && (
          <div className="settings-requests-panel">
            <h3 style={{ margin: "4px 0 16px", color: "#1e293b" }}>Team Join Requests</h3>

            {invitesLoading && <p style={{ color: "#64748b" }}>Loading…</p>}

            {!invitesLoading && invites.length === 0 && (
              <div style={{ color: "#94a3b8", textAlign: "center", padding: "40px 0" }}>
                <FaUserPlus style={{ fontSize: 28, marginBottom: 10, opacity: 0.5 }} />
                <p>No pending team requests</p>
              </div>
            )}

            {invites.map((inv) => (
              <div key={inv._id} className="settings-request-row">
                <div className="settings-request-icon">
                  <FaUserPlus />
                </div>
                <div className="settings-request-info">
                  <strong>{inv.team_name}</strong>
                  <span>Invited by {inv.invited_by_name}</span>
                </div>
                <div className="settings-request-actions">
                  <button
                    className="settings-request-accept"
                    disabled={respondingId === inv._id}
                    onClick={() => handleRespond(inv._id, true)}
                  >
                    <FaCheck /> Accept
                  </button>
                  <button
                    className="settings-request-reject"
                    disabled={respondingId === inv._id}
                    onClick={() => handleRespond(inv._id, false)}
                  >
                    <FaTimes /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === "files" && (
          <div className="settings-files-panel">
            <div className="settings-files-head">
              <div className="settings-files-icon"><FaFileAlt /></div>
              <div>
                <h3>Supported File Types</h3>
                <p>These are the exact file types the bug-detection pipeline accepts — the same list enforced on Upload.</p>
              </div>
            </div>

            {!fileSupport && <p style={{ color: "#94a3b8" }}>Loading…</p>}

            {fileSupport && (
              <>
                <div className="settings-ext-grid">
                  {fileSupport.allowed_extensions.map((ext) => (
                    <div className="settings-ext-chip" key={ext}>
                      <span className="settings-ext-code">{ext}</span>
                      <span className="settings-ext-label">{EXT_LABELS[ext] || ext}</span>
                    </div>
                  ))}
                </div>

                <div className="settings-files-limit">
                  <FaHdd />
                  <span>Maximum file size: <strong>{fileSupport.max_file_mb} MB</strong> per upload</span>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "prefs" && (
          <div className="settings-legal-panel">
            <div className="settings-legal-tabs">
              <button
                className={legalDoc === "terms" ? "active" : ""}
                onClick={() => setLegalDoc("terms")}
              >
                <FaFileContract /> Terms &amp; Conditions
              </button>
              <button
                className={legalDoc === "privacy" ? "active" : ""}
                onClick={() => setLegalDoc("privacy")}
              >
                <FaShieldAlt /> Privacy Policy
              </button>
            </div>

            {!legal && <p style={{ color: "#94a3b8", padding: "20px 0" }}>Loading…</p>}

            {legal && (
              <div className="settings-legal-body">
                {(legalDoc === "terms" ? legal.terms : legal.privacy)}
              </div>
            )}
          </div>
        )}

        {activeTab === "theme" && (
          <div className="settings-theme-panel">
            <div className="settings-files-head">
              <div className="settings-files-icon"><FaPalette /></div>
              <div>
                <h3>Appearance</h3>
                <p>Pick how Bug Detector looks. Your choice is saved to this account and applied automatically everywhere you log in.</p>
              </div>
            </div>

            <div className="settings-theme-grid">
              <button
                type="button"
                className={`settings-theme-card${themeChoice === "light" ? " active" : ""}`}
                onClick={() => chooseTheme("light")}
                disabled={themeSaving}
              >
                <span className="settings-theme-preview settings-theme-preview-light">
                  <span className="settings-theme-preview-dot" />
                  <span className="settings-theme-preview-dot" />
                  <span className="settings-theme-preview-dot" />
                  <span className="settings-theme-preview-bar" />
                  <span className="settings-theme-preview-bar short" />
                </span>
                <span className="settings-theme-card-label">
                  <FaSun /> Light
                  {themeChoice === "light" && <FaCheck className="settings-theme-check" />}
                </span>
              </button>

              <button
                type="button"
                className={`settings-theme-card${themeChoice === "dark" ? " active" : ""}`}
                onClick={() => chooseTheme("dark")}
                disabled={themeSaving}
              >
                <span className="settings-theme-preview settings-theme-preview-dark">
                  <span className="settings-theme-preview-dot" />
                  <span className="settings-theme-preview-dot" />
                  <span className="settings-theme-preview-dot" />
                  <span className="settings-theme-preview-bar" />
                  <span className="settings-theme-preview-bar short" />
                </span>
                <span className="settings-theme-card-label">
                  <FaMoon /> Dark
                  {themeChoice === "dark" && <FaCheck className="settings-theme-check" />}
                </span>
              </button>
            </div>

            {themeSaving && <p className="settings-theme-status">Saving…</p>}
            {themeMsg && (
              <p className="settings-theme-status" style={{ color: themeOk ? "var(--success)" : "var(--danger)" }}>
                {themeMsg}
              </p>
            )}
          </div>
        )}

        {activeTab === "profile" && (
        <>
        <div className="settings-content">

          {/* Left — Profile Info */}
          <div className="card1">
            <h3>
              Profile Information
              {isVerified && <VerifiedBadge size={15} />}
            </h3>

            <div className="settings-avatar-row">
              <Avatar name={name} avatarUrl={avatarUrl} size={64} fontSize={22} />
              <div className="settings-avatar-actions">
                <button
                  type="button"
                  className="settings-avatar-btn"
                  disabled={avatarUploading}
                  onClick={() => avatarInputRef.current && avatarInputRef.current.click()}
                >
                  {avatarUploading ? "Uploading…" : "Change Photo"}
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  disabled={avatarUploading}
                  onChange={handleAvatarFile}
                />
                <span className="settings-avatar-hint">JPG or PNG, up to 5MB</span>
              </div>
            </div>

            <label>Full Name</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />

            <label>Email Address</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="example@email.com" />

            <label>Role</label>
            <input type="text" value={role} onChange={(e) => setRole(e.target.value)} placeholder="QA Engineer" />

            {profileMsg && (
              <p style={{ color: profileOk ? "#16a34a" : "#dc2626", fontSize: "14px" }}>{profileMsg}</p>
            )}

            <button className="btn" onClick={saveProfile}>Save Changes</button>
          </div>

          {/* Right — Change Password */}
          <div className="card2">
            <h3>Change Password</h3>

            <label>Current Password</label>
            <input type="password" value={curPass} onChange={(e) => setCurPass(e.target.value)} placeholder="Enter current password" />

            <label>New Password</label>
            <input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Enter new password" />

            <label>Confirm Password</label>
            <input type="password" value={confirmPass} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirm password" />

            {passMsg && (
              <p style={{ color: passOk ? "#16a34a" : "#dc2626", fontSize: "14px" }}>{passMsg}</p>
            )}

            <button className="btn" onClick={savePassword}>Update Password</button>
          </div>

        </div>

        {/* Claude AI Mode Toggle — full width card */}
        <div style={{
          marginTop: "24px",
          background: "#fff",
          borderRadius: "14px",
          padding: "24px 28px",
          boxShadow: "0 2px 12px rgba(0,0,0,0.07)",
          border: claudeMode ? "2px solid #7c3aed" : "2px solid #e5e7eb",
          transition: "border 0.3s",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>

            {/* Left info */}
            <div style={{ flex: 1, minWidth: "260px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
                <span style={{ fontSize: "22px" }}>🤖</span>
                <h3 style={{ margin: 0, fontSize: "17px", color: "#1e293b" }}>Claude AI Enhanced Analysis</h3>
                {claudeMode && (
                  <span style={{
                    background: "#7c3aed", color: "#fff", fontSize: "11px",
                    padding: "2px 8px", borderRadius: "20px", fontWeight: "600"
                  }}>ACTIVE</span>
                )}
                {!isVerified && (
                  <span style={{
                    background: "linear-gradient(135deg, #fbbf24, #f59e0b)", color: "#fff", fontSize: "11px",
                    padding: "2px 10px", borderRadius: "20px", fontWeight: "700"
                  }}>👑 BUG PLUS</span>
                )}
              </div>
              <p style={{ color: "#64748b", fontSize: "13px", margin: "0 0 12px 0", lineHeight: "1.6" }}>
                When <b>ON</b> — each detected bug is sent to <b>Claude AI</b> for deep analysis:
                enhanced explanations, specific root-cause reasoning, and <b>actual corrected code</b> for every bug.
                <br />
                When <b>OFF</b> — uses the built-in ML model only (fast, no API calls).
              </p>

              <div style={{ display: "flex", gap: "20px", flexWrap: "wrap" }}>
                <div style={{ fontSize: "12px", color: "#64748b" }}>
                  <b style={{ color: "#1e293b" }}>Simple Mode (OFF)</b><br />
                  • ML ensemble model<br />
                  • Fast (~3s per file)<br />
                  • No external API
                </div>
                <div style={{ fontSize: "12px", color: "#64748b" }}>
                  <b style={{ color: "#7c3aed" }}>Claude AI Mode (ON)</b><br />
                  • ML model + Claude API<br />
                  • Slower (~10-30s per bug)<br />
                  • Richer, code-level fixes
                </div>
              </div>

              {claudeMsg && (
                <p style={{
                  marginTop: "12px", fontSize: "13px", padding: "8px 12px", borderRadius: "6px",
                  background: claudeMode ? "#f3e8ff" : "#f1f5f9",
                  color: claudeMode ? "#7c3aed" : "#64748b",
                  border: `1px solid ${claudeMode ? "#ddd6fe" : "#e2e8f0"}`
                }}>{claudeMsg}</p>
              )}
            </div>

            {/* Right toggle */}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", paddingTop: "4px" }}>
              <div
                onClick={() => !claudeSaving && toggleClaude(!claudeMode)}
                style={{
                  width: "64px", height: "34px", borderRadius: "34px", cursor: claudeSaving ? "wait" : "pointer",
                  background: claudeMode ? "#7c3aed" : "#d1d5db",
                  position: "relative", transition: "background 0.3s",
                  boxShadow: claudeMode ? "0 0 12px rgba(124,58,237,0.4)" : "none"
                }}
              >
                <div style={{
                  position: "absolute", top: "4px",
                  left: claudeMode ? "34px" : "4px",
                  width: "26px", height: "26px", borderRadius: "50%",
                  background: "#fff", boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
                  transition: "left 0.3s",
                }} />
              </div>
              <span style={{ fontSize: "12px", fontWeight: "600", color: claudeMode ? "#7c3aed" : "#94a3b8" }}>
                {claudeSaving ? "Saving..." : claudeMode ? "Claude ON" : "Simple"}
              </span>
            </div>

          </div>
        </div>
        </>
        )}

        {upgradePrompt && (
          <div className="team-upgrade-overlay">
            <div className="team-upgrade-card">
              <div className="team-upgrade-icon">👑</div>
              <h2>That's a Bug Plus feature</h2>
              <p>Taking you to Bug Plus…</p>
              <div className="team-upgrade-spinner" />
            </div>
          </div>
        )}

      </div>
    </Sidebar>
  );
}

export default Settings;
