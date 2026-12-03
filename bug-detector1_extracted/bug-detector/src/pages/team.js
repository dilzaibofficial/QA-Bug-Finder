import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FaPlus, FaChevronDown, FaChevronUp, FaCrown } from "react-icons/fa";
import Sidebar from "./Sidebar";
import VerifiedBadge from "./VerifiedBadge";
import Avatar from "./Avatar";
import {
  getMyTeams,
  getTeamInfo,
  createTeam,
  inviteTeamMember,
  removeTeamMember,
  leaveTeam,
  getActiveTeamId,
  setActiveTeamId,
} from "../api";
import "./team.css";

function ProjectCard({ userId, summary, expanded, onToggle, onChanged, flash }) {
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    setLoadingDetail(true);
    getTeamInfo(userId, summary.team_id)
      .then((res) => setDetail(res.team || null))
      .finally(() => setLoadingDetail(false));
  }, [expanded, userId, summary.team_id]);

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return;
    setInviting(true);
    const res = await inviteTeamMember(userId, summary.team_id, inviteEmail.trim());
    setInviting(false);
    if (res.error) return flash(res.error, false);
    setInviteEmail("");
    flash(`Invite sent to ${inviteEmail.trim()}`);
  };

  const handleRemove = async (memberId) => {
    const res = await removeTeamMember(userId, summary.team_id, memberId);
    if (res.error) return flash(res.error, false);
    flash("Member removed");
    getTeamInfo(userId, summary.team_id).then((r) => setDetail(r.team || null));
  };

  const handleLeave = async () => {
    setLeaving(true);
    const res = await leaveTeam(userId, summary.team_id);
    setLeaving(false);
    if (res.error) return flash(res.error, false);
    if (getActiveTeamId() === summary.team_id) setActiveTeamId("");
    flash(summary.role === "owner" ? `"${summary.name}" was disbanded` : "You left the project");
    onChanged();
  };

  return (
    <div className="project-card">
      <div className="project-card-header" onClick={onToggle}>
        <div className="project-card-left">
          <div className="project-card-icon">{summary.name[0]?.toUpperCase() || "P"}</div>
          <div>
            <strong>{summary.name}</strong>
            <span className="project-card-role">
              {summary.role === "owner" && <FaCrown />} {summary.role}
            </span>
          </div>
        </div>
        {expanded ? <FaChevronUp /> : <FaChevronDown />}
      </div>

      <div className={`project-card-body ${expanded ? "open" : ""}`}>
        {loadingDetail && <p style={{ color: "#94a3b8", fontSize: 13 }}>Loading…</p>}

        {detail && (
          <>
            <div className="team-invite-card" style={{ marginBottom: 14 }}>
              <label>Invite a teammate by email</label>
              <div className="team-invite-form">
                <input
                  type="email"
                  placeholder="teammate@example.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleInvite()}
                />
                <button className="team-btn-primary" disabled={inviting} onClick={handleInvite}>
                  {inviting ? "Sending…" : "Send Invite"}
                </button>
              </div>
            </div>

            <div className="team-members-list">
              {detail.members.map((m) => (
                <div className="team-member-row" key={m.id}>
                  <Avatar name={m.name} avatarUrl={m.avatar_url} size={38} fontSize={13} />
                  <div className="team-member-info">
                    <strong>{m.name}{m.is_verified && <VerifiedBadge />}</strong>
                    <span>{m.email}</span>
                  </div>
                  <span className={`team-role-badge ${m.team_role}`}>
                    {m.team_role === "owner" ? "Owner" : "Member"}
                  </span>
                  {detail.my_role === "owner" && m.team_role !== "owner" && (
                    <button className="team-remove-btn" onClick={() => handleRemove(m.id)}>
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>

            <button className="team-leave-btn" disabled={leaving} onClick={handleLeave}>
              {leaving
                ? "Working…"
                : summary.role === "owner"
                ? "Disband Project"
                : "Leave Project"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Team() {
  const navigate = useNavigate();
  const userId = localStorage.getItem("user_id") || "";
  const [upgradePrompt, setUpgradePrompt] = useState(false);

  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  const [showCreate, setShowCreate] = useState(false);
  const [teamName, setTeamName] = useState("");
  const [creating, setCreating] = useState(false);

  const [msg, setMsg] = useState("");
  const [msgOk, setMsgOk] = useState(true);

  const flash = (text, ok = true) => {
    setMsg(text);
    setMsgOk(ok);
    setTimeout(() => setMsg(""), 3500);
  };

  const load = (silent) => {
    if (!userId) {
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    getMyTeams(userId)
      .then((res) => setTeams(res.teams || []))
      .finally(() => !silent && setLoading(false));
  };

  useEffect(() => {
    load(false);
    const id = setInterval(() => load(true), 6000); // real-time refresh
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const handleCreate = async () => {
    if (!teamName.trim()) return;
    setCreating(true);
    const res = await createTeam(userId, teamName.trim());
    setCreating(false);

    if (res.upgrade_required) {
      setUpgradePrompt(true);
      setTimeout(() => navigate("/bug-plus", { state: { reason: "project_limit" } }), 1400);
      return;
    }
    if (res.error) return flash(res.error, false);

    setTeamName("");
    setShowCreate(false);
    flash(`Project "${res.name}" created`);
    load();
  };

  return (
    <Sidebar>
      <div className="team-page">
        <div className="team-header">
          <div className="team-header-left">
            <div className="team-title-icon">👥</div>
            <div>
              <h1>Team &amp; Projects</h1>
              <p>
                Create one project per team you work with. Everyone in a
                project shares the same uploads and bug reports — switch
                between projects any time from the top bar.
              </p>
            </div>
          </div>

          <button className="team-btn-primary" onClick={() => setShowCreate((v) => !v)}>
            <FaPlus /> New Project
          </button>
        </div>

        {msg && (
          <div className={`team-flash ${msgOk ? "team-flash-ok" : "team-flash-err"}`}>{msg}</div>
        )}

        <div className={`team-create-slide ${showCreate ? "open" : ""}`}>
          <div className="team-create-form">
            <input
              type="text"
              placeholder="Project name (e.g. Voxa App)"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
              autoFocus={showCreate}
            />
            <button
              className="team-btn-primary"
              disabled={creating || !teamName.trim()}
              onClick={handleCreate}
            >
              {creating ? "Creating…" : "Create"}
            </button>
          </div>
        </div>

        {loading && <p style={{ color: "#94a3b8" }}>Loading…</p>}

        {!loading && teams.length === 0 && (
          <div className="team-personal-card">
            <div className="team-personal-icon">🙍</div>
            <h2>You're only on Personal right now</h2>
            <p>Create your first project above to start sharing files with a team.</p>
          </div>
        )}

        <div className="projects-list">
          {teams.map((t) => (
            <ProjectCard
              key={t.team_id}
              userId={userId}
              summary={t}
              expanded={expandedId === t.team_id}
              onToggle={() => setExpandedId(expandedId === t.team_id ? null : t.team_id)}
              onChanged={load}
              flash={flash}
            />
          ))}
        </div>

        {upgradePrompt && (
          <div className="team-upgrade-overlay">
            <div className="team-upgrade-card">
              <div className="team-upgrade-icon">👑</div>
              <h2>Free plan limit reached</h2>
              <p>You can own 1 project for free. Taking you to Bug Plus…</p>
              <div className="team-upgrade-spinner" />
            </div>
          </div>
        )}
      </div>
    </Sidebar>
  );
}

export default Team;
