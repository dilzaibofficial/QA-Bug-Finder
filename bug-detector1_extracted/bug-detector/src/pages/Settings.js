import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  FaUser, FaLock, FaMagic, FaPalette, FaUserPlus, FaFileAlt, FaFileContract, FaShieldAlt,
  FaCheck, FaTimes, FaSun, FaMoon, FaEye, FaEyeSlash, FaHdd, FaCrown, FaCamera, FaBolt,
  FaCheckCircle, FaExclamationCircle, FaInbox, FaCircle,
} from "react-icons/fa";
import Sidebar, { PROFILE_EVENT } from "./Sidebar";
import VerifiedBadge from "./VerifiedBadge";
import Avatar from "./Avatar";
import {
  getProfile, updateProfile, updatePassword, getClaudeMode, setClaudeMode,
  getMyInvites, respondToInvite, getFileSupport, getLegal, uploadAvatar,
  getThemePref, setThemePref,
} from "../api";
import { applyTheme, getStoredTheme } from "../theme";
import "./settingsx.css";

const TABS = [
  { key: "profile",    label: "Profile",       hint: "Name, email & photo",    icon: <FaUser /> },
  { key: "security",   label: "Security",      hint: "Change your password",   icon: <FaLock /> },
  { key: "ai",         label: "AI analysis",   hint: "Simple ML or Claude AI", icon: <FaMagic /> },
  { key: "appearance", label: "Appearance",    hint: "Light or dark theme",    icon: <FaPalette /> },
  { key: "requests",   label: "Team requests", hint: "Project invitations",    icon: <FaUserPlus /> },
  { key: "files",      label: "File types",    hint: "What you can upload",    icon: <FaFileAlt /> },
  { key: "legal",      label: "Legal",         hint: "Terms & privacy",        icon: <FaFileContract /> },
];
const TAB_KEYS = TABS.map((t) => t.key);
const LEGACY_TABS = { theme: "appearance", prefs: "legal" }; // old ?tab= names

const EXT_LABELS = {
  ".zip": "ZIP Archive", ".java": "Java", ".py": "Python", ".js": "JavaScript",
  ".ts": "TypeScript", ".log": "Log File", ".txt": "Plain Text", ".cpp": "C++",
  ".c": "C", ".cs": "C#",
};

/* a small inline status line that is announced to screen readers */
function Status({ msg }) {
  if (!msg || !msg.text) return <div className="sx-status" role="status" aria-live="polite" />;
  return (
    <div className={`sx-status ${msg.ok ? "is-ok" : "is-bad"}`} role="status" aria-live="polite">
      {msg.ok ? <FaCheckCircle aria-hidden="true" /> : <FaExclamationCircle aria-hidden="true" />}
      <span>{msg.text}</span>
    </div>
  );
}

function PasswordField({ id, label, value, onChange, show, onToggle, autoComplete, placeholder }) {
  return (
    <div className="sx-field">
      <label htmlFor={id}>{label}</label>
      <div className="sx-input-wrap">
        <input
          id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete} placeholder={placeholder}
        />
        <button type="button" className="sx-eye" onClick={onToggle} aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
          {show ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function Settings() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const userId = localStorage.getItem("user_id") || "";

  const rawTab = params.get("tab") || "profile";
  const tabFromUrl = LEGACY_TABS[rawTab] || rawTab;
  const activeTab = TAB_KEYS.includes(tabFromUrl) ? tabFromUrl : "profile";
  const selectTab = (key) => setParams(key === "profile" ? {} : { tab: key }, { replace: true });
  const tabRefs = useRef({});

  const [isVerified, setIsVerified] = useState(false);
  const [upgradePrompt, setUpgradePrompt] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const avatarInputRef = useRef(null);

  const [invites, setInvites] = useState([]);
  const [invitesLoading, setInvitesLoading] = useState(true);
  const [respondingId, setRespondingId] = useState(null);

  const [name, setName]   = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole]   = useState("QA Engineer");
  const [saved, setSaved] = useState({ name: "", email: "", role: "QA Engineer" });
  const [profileLoaded, setProfileLoaded] = useState(false);

  const [curPass, setCurPass]     = useState("");
  const [newPass, setNewPass]     = useState("");
  const [confirmPass, setConfirm] = useState("");
  const [showPw, setShowPw]       = useState({ cur: false, next: false, confirm: false });

  const [msgs, setMsgs] = useState({}); // { profile, password, claude, theme } → { ok, text }
  const [saving, setSaving] = useState(""); // "profile" | "password" | ""
  const timers = useRef({});

  const [claudeMode, setClaudeModeState] = useState(false);
  const [claudeSaving, setClaudeSaving]  = useState(false);

  const [fileSupport, setFileSupport] = useState(null);
  const [legal, setLegal] = useState(null);
  const [legalDoc, setLegalDoc] = useState("terms"); // "terms" | "privacy"

  const [themeChoice, setThemeChoice] = useState(getStoredTheme());
  const [themeSaving, setThemeSaving] = useState(false);

  const flash = useCallback((area, ok, text, ms = 3500) => {
    clearTimeout(timers.current[area]);
    setMsgs((m) => ({ ...m, [area]: { ok, text } }));
    timers.current[area] = setTimeout(() => setMsgs((m) => ({ ...m, [area]: null })), ms);
  }, []);
  useEffect(() => {
    const t = timers.current;
    return () => Object.values(t).forEach(clearTimeout);
  }, []);

  useEffect(() => {
    if (!userId) { setProfileLoaded(true); return; }
    getProfile(userId).then((res) => {
      if (!res.error) {
        setName(res.name || "");
        setEmail(res.email || "");
        setRole(res.role || "QA Engineer");
        setSaved({ name: res.name || "", email: res.email || "", role: res.role || "QA Engineer" });
        setIsVerified(!!res.is_verified);
        setAvatarUrl(res.avatar_url || "");
      }
    }).catch(() => {}).finally(() => setProfileLoaded(true));
    getClaudeMode(userId).then((res) => {
      setClaudeModeState(res.claude_mode || false);
      localStorage.setItem("claude_mode", res.claude_mode ? "true" : "false");
    }).catch(() => {});
    getThemePref(userId).then((res) => {
      if (!res.error) setThemeChoice(applyTheme(res.theme));
    }).catch(() => {});
  }, [userId]);

  const loadInvites = useCallback(() => {
    if (!userId) { setInvitesLoading(false); return; }
    getMyInvites(userId)
      .then((res) => setInvites(res.invites || []))
      .catch(() => {})
      .finally(() => setInvitesLoading(false));
  }, [userId]);
  useEffect(() => { loadInvites(); }, [loadInvites]);

  useEffect(() => {
    if (activeTab === "files" && !fileSupport) {
      getFileSupport().then((res) => !res.error && setFileSupport(res)).catch(() => {});
    }
    if (activeTab === "legal" && !legal) {
      getLegal().then((res) => !res.error && setLegal(res)).catch(() => {});
    }
  }, [activeTab, fileSupport, legal]);

  /* ── actions ── */
  const handleRespond = async (inviteId, accept) => {
    setRespondingId(inviteId);
    try {
      const res = await respondToInvite(userId, inviteId, accept);
      if (!res.error) setInvites((prev) => prev.filter((i) => i._id !== inviteId));
    } finally {
      setRespondingId(null);
    }
  };

  const dirty = name !== saved.name || email !== saved.email || role !== saved.role;

  const saveProfile = async (e) => {
    e.preventDefault();
    if (!dirty || saving) return;
    setSaving("profile");
    try {
      const res = await updateProfile(userId, { name, email, role });
      const ok = !res.error;
      flash("profile", ok, res.error || res.message || "Profile updated");
      if (ok) {
        setSaved({ name, email, role });
        localStorage.setItem("user_name", name);
        window.dispatchEvent(new CustomEvent(PROFILE_EVENT, { detail: { name, email, role } }));
      }
    } catch {
      flash("profile", false, "Couldn't save your profile — please try again.");
    } finally {
      setSaving("");
    }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (newPass !== confirmPass) { flash("password", false, "New passwords do not match"); return; }
    if (newPass.length < 6) { flash("password", false, "Password must be at least 6 characters"); return; }
    setSaving("password");
    try {
      const res = await updatePassword(userId, curPass, newPass);
      flash("password", !res.error, res.error || res.message || "Password updated");
      if (!res.error) { setCurPass(""); setNewPass(""); setConfirm(""); }
    } catch {
      flash("password", false, "Couldn't update your password — please try again.");
    } finally {
      setSaving("");
    }
  };

  const goUpgrade = () => {
    setUpgradePrompt(true);
    setTimeout(() => navigate("/bug-plus", { state: { reason: "claude_ai" } }), 1400);
  };

  const chooseMode = async (val) => {
    if (claudeSaving || val === claudeMode) return;
    if (val && !isVerified) { goUpgrade(); return; }
    setClaudeSaving(true);
    setClaudeModeState(val);
    localStorage.setItem("claude_mode", val ? "true" : "false");
    try {
      const res = await setClaudeMode(userId, val);
      if (res.upgrade_required) {
        setClaudeModeState(false);
        localStorage.setItem("claude_mode", "false");
        goUpgrade();
        return;
      }
      flash("claude", !res.error, res.error || (val
        ? "Claude AI mode enabled — your next upload will use Claude for enhanced analysis."
        : "Switched to Simple ML mode."), 4500);
    } catch {
      setClaudeModeState(!val);
      localStorage.setItem("claude_mode", !val ? "true" : "false");
      flash("claude", false, "Couldn't save that — please try again.");
    } finally {
      setClaudeSaving(false);
    }
  };

  const chooseTheme = async (value) => {
    if (value === themeChoice || themeSaving) return;
    const previous = themeChoice;
    applyTheme(value);
    setThemeChoice(value);
    setThemeSaving(true);
    try {
      const res = await setThemePref(userId, value);
      if (res.error) throw new Error(res.error);
    } catch (err) {
      applyTheme(previous);
      setThemeChoice(previous);
      flash("theme", false, (err && err.message) || "Couldn't save your theme.");
    } finally {
      setThemeSaving(false);
    }
  };

  const handleAvatarFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setAvatarUploading(true);
    try {
      const res = await uploadAvatar(userId, file);
      if (!res.error) {
        setAvatarUrl(res.avatar_url || "");
        window.dispatchEvent(new CustomEvent(PROFILE_EVENT, { detail: { avatar_url: res.avatar_url || "" } }));
        flash("profile", true, "Profile photo updated");
      } else {
        flash("profile", false, res.error);
      }
    } catch {
      flash("profile", false, "Couldn't upload that photo — please try again.");
    } finally {
      setAvatarUploading(false);
    }
  };

  const onTabKey = (e) => {
    const idx = TAB_KEYS.indexOf(activeTab);
    let next = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (idx + 1) % TAB_KEYS.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (idx - 1 + TAB_KEYS.length) % TAB_KEYS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TAB_KEYS.length - 1;
    if (next === null) return;
    e.preventDefault();
    selectTab(TAB_KEYS[next]);
    const btn = tabRefs.current[TAB_KEYS[next]];
    if (btn) btn.focus();
  };

  const current = TABS.find((t) => t.key === activeTab);
  const pwMatch = newPass.length > 0 && newPass === confirmPass;
  const pwLong = newPass.length >= 6;
  const canSavePw = curPass && newPass && confirmPass && saving !== "password";

  return (
    <Sidebar>
      <div className="sx">

        <header className="sx-top sx-rise">
          <h1>Settings</h1>
          <p>Manage your account, how bugs are analyzed and how Bug Detector looks.</p>
        </header>

        <div className="sx-layout">

          {/* ── section nav ── */}
          <div className="sx-nav sx-rise" style={{ "--i": 1 }} role="tablist" aria-label="Settings sections" onKeyDown={onTabKey}>
            {TABS.map((t) => (
              <button
                key={t.key} type="button" role="tab" id={`sx-tab-${t.key}`} aria-controls="sx-panel"
                aria-selected={activeTab === t.key} tabIndex={activeTab === t.key ? 0 : -1}
                ref={(el) => { tabRefs.current[t.key] = el; }}
                className={`sx-tab${activeTab === t.key ? " on" : ""}`}
                onClick={() => selectTab(t.key)}
              >
                <span className="sx-tab-ico" aria-hidden="true">{t.icon}</span>
                <span className="sx-tab-text">
                  <span className="sx-tab-label">{t.label}</span>
                  <small>{t.hint}</small>
                </span>
                {t.key === "requests" && invites.length > 0 && (
                  <span className="sx-tab-badge" aria-label={`${invites.length} pending`}>{invites.length}</span>
                )}
              </button>
            ))}
          </div>

          {/* ── panel ── */}
          <section className="sx-panel sx-rise" style={{ "--i": 2 }} role="tabpanel" id="sx-panel" aria-labelledby={`sx-tab-${activeTab}`}>
            <div className="sx-panel-head">
              <span className="sx-panel-ico" aria-hidden="true">{current.icon}</span>
              <div>
                <h2>{current.label}</h2>
                <p>{current.hint}</p>
              </div>
            </div>

            {/* PROFILE */}
            {activeTab === "profile" && (
              <form className="sx-body" onSubmit={saveProfile} noValidate>
                <div className="sx-hero">
                  <div className="sx-avatar">
                    <Avatar name={name} avatarUrl={avatarUrl} size={88} fontSize={30} />
                    <button
                      type="button" className="sx-avatar-cam" disabled={avatarUploading} aria-label="Change profile photo"
                      onClick={() => avatarInputRef.current && avatarInputRef.current.click()}
                    >
                      <FaCamera aria-hidden="true" />
                    </button>
                    <input ref={avatarInputRef} type="file" accept="image/*" hidden disabled={avatarUploading} onChange={handleAvatarFile} />
                  </div>
                  <div className="sx-hero-text">
                    <div className="sx-hero-name">
                      <strong>{name || "Your name"}</strong>
                      {isVerified && <VerifiedBadge size={16} />}
                    </div>
                    <span className="sx-hero-mail">{email || "—"}</span>
                    <div className="sx-hero-actions">
                      <button
                        type="button" className="sx-btn sx-btn-outline" disabled={avatarUploading}
                        onClick={() => avatarInputRef.current && avatarInputRef.current.click()}
                      >
                        <FaCamera aria-hidden="true" /> {avatarUploading ? "Uploading…" : "Change photo"}
                      </button>
                      <small>JPG or PNG, up to 5 MB</small>
                    </div>
                  </div>
                </div>

                <div className="sx-grid">
                  <div className="sx-field">
                    <label htmlFor="sx-name">Full name</label>
                    <input id="sx-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" disabled={!profileLoaded} />
                  </div>
                  <div className="sx-field">
                    <label htmlFor="sx-role">Role</label>
                    <input id="sx-role" type="text" value={role} onChange={(e) => setRole(e.target.value)} placeholder="QA Engineer" autoComplete="organization-title" disabled={!profileLoaded} />
                  </div>
                  <div className="sx-field sx-span">
                    <label htmlFor="sx-email">Email address</label>
                    <input id="sx-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="example@email.com" autoComplete="email" disabled={!profileLoaded} />
                  </div>
                </div>

                <div className="sx-actions">
                  <button type="submit" className="sx-btn sx-btn-solid" disabled={!dirty || saving === "profile"}>
                    {saving === "profile" ? "Saving…" : "Save changes"}
                  </button>
                  {dirty && saving !== "profile" && <span className="sx-hint">You have unsaved changes</span>}
                  <Status msg={msgs.profile} />
                </div>
              </form>
            )}

            {/* SECURITY */}
            {activeTab === "security" && (
              <form className="sx-body" onSubmit={savePassword} noValidate>
                <p className="sx-lead">Use a password you don't use anywhere else. You'll stay signed in on this device.</p>
                <div className="sx-grid">
                  <div className="sx-span">
                    <PasswordField id="sx-cur" label="Current password" value={curPass} onChange={setCurPass} autoComplete="current-password"
                      show={showPw.cur} onToggle={() => setShowPw((s) => ({ ...s, cur: !s.cur }))} placeholder="Enter current password" />
                  </div>
                  <PasswordField id="sx-new" label="New password" value={newPass} onChange={setNewPass} autoComplete="new-password"
                    show={showPw.next} onToggle={() => setShowPw((s) => ({ ...s, next: !s.next }))} placeholder="Enter new password" />
                  <PasswordField id="sx-confirm" label="Confirm new password" value={confirmPass} onChange={setConfirm} autoComplete="new-password"
                    show={showPw.confirm} onToggle={() => setShowPw((s) => ({ ...s, confirm: !s.confirm }))} placeholder="Re-enter new password" />
                </div>

                <ul className="sx-checks" aria-label="Password requirements">
                  <li className={pwLong ? "ok" : ""}>{pwLong ? <FaCheckCircle aria-hidden="true" /> : <FaCircle aria-hidden="true" />} At least 6 characters</li>
                  <li className={pwMatch ? "ok" : ""}>{pwMatch ? <FaCheckCircle aria-hidden="true" /> : <FaCircle aria-hidden="true" />} Both new passwords match</li>
                </ul>

                <div className="sx-actions">
                  <button type="submit" className="sx-btn sx-btn-solid" disabled={!canSavePw}>
                    {saving === "password" ? "Updating…" : "Update password"}
                  </button>
                  <Status msg={msgs.password} />
                </div>
              </form>
            )}

            {/* AI ANALYSIS */}
            {activeTab === "ai" && (
              <div className="sx-body">
                <p className="sx-lead">
                  Choose how each detected bug is explained. This applies to your <strong>next upload</strong>.
                </p>

                <div className="sx-modes" role="radiogroup" aria-label="Analysis mode">
                  <button
                    type="button" role="radio" aria-checked={!claudeMode} disabled={claudeSaving}
                    className={`sx-mode${!claudeMode ? " on" : ""}`} onClick={() => chooseMode(false)}
                  >
                    <span className="sx-mode-top">
                      <span className="sx-mode-ico"><FaBolt aria-hidden="true" /></span>
                      <span className="sx-mode-title">Simple ML</span>
                      <span className="sx-mode-radio" aria-hidden="true">{!claudeMode && <FaCheck />}</span>
                    </span>
                    <span className="sx-mode-desc">The built-in machine-learning model only — fast, with no external API calls.</span>
                    <span className="sx-pts">
                      <span>ML ensemble model</span>
                      <span>Fast (~3 s per file)</span>
                      <span>No external API</span>
                    </span>
                  </button>

                  <button
                    type="button" role="radio" aria-checked={claudeMode} disabled={claudeSaving}
                    className={`sx-mode is-ai${claudeMode ? " on" : ""}`} onClick={() => chooseMode(true)}
                  >
                    <span className="sx-mode-top">
                      <span className="sx-mode-ico"><FaMagic aria-hidden="true" /></span>
                      <span className="sx-mode-title">Claude AI</span>
                      {!isVerified && <span className="sx-plus"><FaCrown aria-hidden="true" /> Bug Plus</span>}
                      <span className="sx-mode-radio" aria-hidden="true">{claudeMode && <FaCheck />}</span>
                    </span>
                    <span className="sx-mode-desc">Every bug is sent to Claude for deep analysis, root-cause reasoning and corrected code.</span>
                    <span className="sx-pts">
                      <span>ML model + Claude API</span>
                      <span>Slower (~10–30 s per bug)</span>
                      <span>Richer, code-level fixes</span>
                    </span>
                  </button>
                </div>

                <div className="sx-actions">
                  {claudeSaving && <span className="sx-hint">Saving…</span>}
                  <Status msg={msgs.claude} />
                </div>
              </div>
            )}

            {/* APPEARANCE */}
            {activeTab === "appearance" && (
              <div className="sx-body">
                <p className="sx-lead">Your choice is saved to this account and applied everywhere you sign in.</p>
                <div className="sx-themes" role="radiogroup" aria-label="Theme">
                  {[{ v: "light", label: "Light", icon: <FaSun aria-hidden="true" /> }, { v: "dark", label: "Dark", icon: <FaMoon aria-hidden="true" /> }].map((t) => (
                    <button
                      key={t.v} type="button" role="radio" aria-checked={themeChoice === t.v} disabled={themeSaving}
                      className={`sx-theme${themeChoice === t.v ? " on" : ""}`} onClick={() => chooseTheme(t.v)}
                    >
                      <span className={`sx-theme-prev is-${t.v}`} aria-hidden="true">
                        <i /><i /><i />
                        <b /><b className="short" />
                      </span>
                      <span className="sx-theme-label">
                        {t.icon} {t.label}
                        {themeChoice === t.v && <FaCheck className="sx-theme-check" aria-hidden="true" />}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="sx-actions">
                  {themeSaving && <span className="sx-hint">Saving…</span>}
                  <Status msg={msgs.theme} />
                </div>
              </div>
            )}

            {/* TEAM REQUESTS */}
            {activeTab === "requests" && (
              <div className="sx-body">
                {invitesLoading ? (
                  <div className="sx-skels" aria-hidden="true"><div className="sx-skel" /><div className="sx-skel" /></div>
                ) : invites.length === 0 ? (
                  <div className="sx-empty">
                    <span className="sx-empty-ico" aria-hidden="true"><FaInbox /></span>
                    <h3>No pending team requests</h3>
                    <p>When someone invites you to a project, the invitation shows up here.</p>
                  </div>
                ) : (
                  <ul className="sx-invites">
                    {invites.map((inv) => (
                      <li key={inv._id} className="sx-invite">
                        <span className="sx-invite-ico" aria-hidden="true"><FaUserPlus /></span>
                        <div className="sx-invite-info">
                          <strong>{inv.team_name}</strong>
                          <span>Invited by {inv.invited_by_name}</span>
                        </div>
                        <div className="sx-invite-actions">
                          <button type="button" className="sx-btn sx-btn-solid" disabled={respondingId === inv._id} onClick={() => handleRespond(inv._id, true)}>
                            <FaCheck aria-hidden="true" /> Accept
                          </button>
                          <button type="button" className="sx-btn sx-btn-danger" disabled={respondingId === inv._id} onClick={() => handleRespond(inv._id, false)}>
                            <FaTimes aria-hidden="true" /> Reject
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* FILE TYPES */}
            {activeTab === "files" && (
              <div className="sx-body">
                <p className="sx-lead">These are the exact file types the bug-detection pipeline accepts — the same list enforced on Upload.</p>
                {!fileSupport ? (
                  <div className="sx-skels" aria-hidden="true"><div className="sx-skel" /></div>
                ) : (
                  <>
                    <ul className="sx-exts">
                      {fileSupport.allowed_extensions.map((ext) => (
                        <li className="sx-ext" key={ext}>
                          <code>{ext}</code>
                          <span>{EXT_LABELS[ext] || ext}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="sx-callout">
                      <FaHdd aria-hidden="true" />
                      <span>Maximum file size: <strong>{fileSupport.max_file_mb} MB</strong> per upload</span>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* LEGAL */}
            {activeTab === "legal" && (
              <div className="sx-body">
                <div className="sx-seg" role="group" aria-label="Legal document">
                  <button type="button" aria-pressed={legalDoc === "terms"} className={legalDoc === "terms" ? "on" : ""} onClick={() => setLegalDoc("terms")}>
                    <FaFileContract aria-hidden="true" /> Terms &amp; Conditions
                  </button>
                  <button type="button" aria-pressed={legalDoc === "privacy"} className={legalDoc === "privacy" ? "on" : ""} onClick={() => setLegalDoc("privacy")}>
                    <FaShieldAlt aria-hidden="true" /> Privacy Policy
                  </button>
                </div>
                {!legal ? (
                  <div className="sx-skels" aria-hidden="true"><div className="sx-skel tall" /></div>
                ) : (
                  <div className="sx-legal" tabIndex={0} aria-label={legalDoc === "terms" ? "Terms and Conditions" : "Privacy Policy"}>
                    {legalDoc === "terms" ? legal.terms : legal.privacy}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {upgradePrompt && (
          <div className="sx-upgrade" role="status" aria-live="polite">
            <div className="sx-upgrade-card">
              <span className="sx-upgrade-ico" aria-hidden="true"><FaCrown /></span>
              <h2>That's a Bug Plus feature</h2>
              <p>Taking you to Bug Plus…</p>
              <span className="sx-spinner" aria-hidden="true" />
            </div>
          </div>
        )}

      </div>
    </Sidebar>
  );
}

export default Settings;
