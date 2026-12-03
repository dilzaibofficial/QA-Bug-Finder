import React, { useEffect, useRef, useState } from "react";
import { FaChevronDown, FaUser, FaUsers, FaPlus } from "react-icons/fa";
import { useNavigate } from "react-router-dom";
import { getMyTeams, getActiveTeamId, setActiveTeamId } from "../api";
import "./projectswitcher.css";

function ProjectSwitcher() {
  const navigate = useNavigate();
  const userId = localStorage.getItem("user_id") || "";
  const [teams, setTeams] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState(getActiveTeamId());
  const boxRef = useRef(null);

  useEffect(() => {
    if (!userId) return;
    getMyTeams(userId).then((res) => setTeams(res.teams || []));
  }, [userId]);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const activeTeam = teams.find((t) => t.team_id === activeId);
  const label = activeId ? activeTeam?.name || "Loading…" : "Personal";

  const choose = (teamId) => {
    setActiveTeamId(teamId);
    setActiveId(teamId);
    setOpen(false);
    window.location.reload();
  };

  return (
    <div className="ps-wrap" ref={boxRef}>
      <button className="ps-trigger" onClick={() => setOpen((v) => !v)}>
        <span className="ps-icon">{activeId ? <FaUsers /> : <FaUser />}</span>
        <span className="ps-label">{label}</span>
        <FaChevronDown className={`ps-caret ${open ? "ps-caret-open" : ""}`} />
      </button>

      {open && (
        <div className="ps-menu">
          <div className="ps-menu-label">Switch project</div>

          <button
            className={`ps-item ${!activeId ? "ps-item-active" : ""}`}
            onClick={() => choose("")}
          >
            <FaUser /> Personal
          </button>

          {teams.map((t) => (
            <button
              key={t.team_id}
              className={`ps-item ${activeId === t.team_id ? "ps-item-active" : ""}`}
              onClick={() => choose(t.team_id)}
            >
              <FaUsers />
              <span className="ps-item-name">{t.name}</span>
              <span className="ps-item-role">{t.role}</span>
            </button>
          ))}

          <button
            className="ps-new-btn"
            onClick={() => {
              setOpen(false);
              navigate("/team");
            }}
          >
            <FaPlus /> New Project / Manage
          </button>
        </div>
      )}
    </div>
  );
}

export default ProjectSwitcher;
