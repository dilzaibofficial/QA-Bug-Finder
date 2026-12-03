import React from "react";
import { getAvatarFullUrl } from "../api";

const COLORS = ["#1667a8", "#7c3aed", "#0e7a3f", "#c2650a", "#c00d0d", "#0891b2", "#be185d"];

function colorFor(name) {
  const s = name || "?";
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = s.charCodeAt(i) + ((hash << 5) - hash);
  return COLORS[Math.abs(hash) % COLORS.length];
}

function initialsOf(name) {
  return (name || "?")
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

// Shows the user's uploaded photo, or a colored initials circle as fallback.
function Avatar({ name, avatarUrl, size = 32, fontSize }) {
  const style = {
    width: size,
    height: size,
    minWidth: size,
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 700,
    color: "#fff",
    fontSize: fontSize || Math.round(size * 0.4),
    overflow: "hidden",
    flexShrink: 0,
  };

  if (avatarUrl) {
    return (
      <img
        src={getAvatarFullUrl(avatarUrl)}
        alt={name || "avatar"}
        style={{ ...style, objectFit: "cover", background: "#e2e8f0" }}
      />
    );
  }

  return (
    <div style={{ ...style, background: colorFor(name) }}>
      {initialsOf(name)}
    </div>
  );
}

export default Avatar;
