// Set REACT_APP_API_BASE in a .env file (or the host's env config) to point at
// a deployed backend — falls back to localhost for local dev.
const BASE = `${process.env.REACT_APP_API_BASE || "http://localhost:5000"}/api`;

const get = (url) =>
  fetch(`${BASE}${url}`).then((r) => r.json());

const post = (url, body) =>
  fetch(`${BASE}${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.json());

const put = (url, body) =>
  fetch(`${BASE}${url}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.json());

const del = (url) =>
  fetch(`${BASE}${url}`, { method: "DELETE" }).then((r) => r.json());

// ── Active project/team scope ──────────────────────────────────────────────
// "" / null = Personal. Otherwise a team_id. Every data screen reads this so
// the whole app always knows which project it's currently looking at.
export const getActiveTeamId = () => localStorage.getItem("active_team_id") || "";
export const setActiveTeamId = (teamId) => {
  if (teamId) localStorage.setItem("active_team_id", teamId);
  else localStorage.removeItem("active_team_id");
};

// ── Auth ────────────────────────────────────────────────────────────────────
export const login = (email, password) =>
  post("/auth/login", { email, password });

export const signup = (name, email, password) =>
  post("/auth/signup", { name, email, password });

export const googleLogin = (credential) =>
  post("/auth/google", { credential });

export const forgotPassword = (email) =>
  post("/auth/forgot-password", { email });

export const verifyOtp = (email, otp) =>
  post("/auth/verify-otp", { email, otp });

export const resetPassword = (email, newPassword) =>
  post("/auth/reset-password", { email, new_password: newPassword });

// ── Dashboard ───────────────────────────────────────────────────────────────
export const getDashboardStats = (userId) =>
  get(`/dashboard/stats?user_id=${userId}&team_id=${getActiveTeamId()}`);

// ── Upload ──────────────────────────────────────────────────────────────────
export const uploadFile = (file, userId, useClaude = false, teamId = undefined) => {
  const form = new FormData();
  form.append("file", file);
  form.append("user_id", userId);
  form.append("use_claude", useClaude ? "true" : "false");
  const resolvedTeamId = teamId !== undefined ? teamId : getActiveTeamId();
  if (resolvedTeamId) form.append("team_id", resolvedTeamId);
  return fetch(`${BASE}/upload`, { method: "POST", body: form }).then((r) =>
    r.json()
  );
};

// Several files or a whole folder: items = [{ file: File, path: "src/a/b.py" }].
// The server bundles them into one zip so they behave like any other zip upload.
export const uploadFiles = (items, userId, useClaude = false, teamId = undefined) => {
  const form = new FormData();
  items.forEach(({ file, path }) => {
    form.append("files", file);
    form.append("paths", path || file.name);
  });
  form.append("user_id", userId);
  form.append("use_claude", useClaude ? "true" : "false");
  const resolvedTeamId = teamId !== undefined ? teamId : getActiveTeamId();
  if (resolvedTeamId) form.append("team_id", resolvedTeamId);
  return fetch(`${BASE}/upload`, { method: "POST", body: form }).then((r) => r.json());
};

export const getUploadStatus = (analysisId) =>
  get(`/upload/status/${analysisId}`);

// ── AI Bug Fixer (Bug Plus) ──────────────────────────────────────────────────
// paths = null → "fix everything the ML model flagged"; paths = [..] → exactly those files.
export const aiFixStatus = (userId) => get(`/ai-fix/status?user_id=${encodeURIComponent(userId)}`);

export const aiFixPlan = (userId, uploadId, paths = null) =>
  post("/ai-fix/plan", { user_id: userId, upload_id: uploadId, paths });

export const aiFixStart = (userId, userName, uploadId, paths = null) =>
  post("/ai-fix/start", { user_id: userId, user_name: userName, upload_id: uploadId, paths });

export const aiFixJob = (jobId, userId) =>
  get(`/ai-fix/job/${jobId}?user_id=${encodeURIComponent(userId)}`);

export const aiFixLatest = (uploadId, userId) =>
  get(`/ai-fix/latest?upload_id=${uploadId}&user_id=${encodeURIComponent(userId)}`);

export const aiFixDiff = (jobId, path, userId) =>
  get(`/ai-fix/job/${jobId}/diff?path=${encodeURIComponent(path)}&user_id=${encodeURIComponent(userId)}`);

export const aiFixUndo = (jobId, userId, userName, paths = null, force = false) =>
  post(`/ai-fix/job/${jobId}/undo`, { user_id: userId, user_name: userName, paths, force });

// ── Buggy Bot (public chat on the sign-in / sign-up pages) ────────────────────
// Streams the reply (Server-Sent Events) and calls onDelta(textChunk) as it
// arrives. Resolves with { source: "local" | "ai" | "fallback" | "limit" }.
export async function streamBotChat({ name, message, history, signal, onDelta }) {
  const res = await fetch(`${BASE}/bot/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, message, history }),
    signal,
  });
  if (!res.ok) {
    let msg = "Buggy Bot is unavailable right now. Please try again in a moment.";
    try { msg = (await res.json()).error || msg; } catch { /* keep default */ }
    throw Object.assign(new Error(msg), { status: res.status });
  }

  let source = "ai";
  const handle = (block) => {
    const line = block.split("\n").find((l) => l.startsWith("data:"));
    if (!line) return;
    let ev;
    try { ev = JSON.parse(line.slice(5).trim()); } catch { return; }
    if (ev.t === "delta") onDelta(ev.text || "");
    else if (ev.t === "done") source = ev.source || source;
    else if (ev.t === "error") throw new Error(ev.message || "Something went wrong.");
  };

  if (!res.body || !res.body.getReader) {          // very old browsers: no streaming, read it all
    (await res.text()).split("\n\n").forEach(handle);
    return { source };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf("\n\n")) !== -1) {
      handle(buffer.slice(0, cut));
      buffer = buffer.slice(cut + 2);
    }
  }
  if (buffer.trim()) handle(buffer);
  return { source };
}

// ── Reports ─────────────────────────────────────────────────────────────────
export const getReports = (userId, filters = {}) => {
  const params = new URLSearchParams({ user_id: userId, team_id: getActiveTeamId(), ...filters });
  return get(`/reports?${params}`);
};

export const updateBugStatus = (bugId, status) =>
  put(`/reports/bug/${bugId}/status`, { status });

export const getReportsSummary = (userId) => {
  const params = new URLSearchParams({ user_id: userId, team_id: getActiveTeamId() });
  return get(`/reports/summary?${params}`);
};

// Bugs across ALL of the current scope's uploads (not just the latest
// analysis) — used by the dashboard detail cards.
export const getAllBugs = (userId, filters = {}) => {
  const params = new URLSearchParams({ user_id: userId, team_id: getActiveTeamId(), ...filters });
  return get(`/reports/all?${params}`);
};

// ── Upload detail (real file structure / real file content) ───────────────────
export const getUploadTree = (uploadId) =>
  get(`/upload/tree/${uploadId}`);

export const getFileContent = (uploadId, path) =>
  get(`/upload/content/${uploadId}?path=${encodeURIComponent(path)}`);

export const getDownloadUrl = (uploadId, path) =>
  `${BASE}/upload/download/${uploadId}${path ? `?path=${encodeURIComponent(path)}` : ""}`;

export const getAbsPath = (uploadId, path) =>
  get(`/upload/abs-path/${uploadId}${path ? `?path=${encodeURIComponent(path)}` : ""}`);

// Ask the browser to open a real on-disk file in VS Code (vscode:// protocol
// handler, registered by the VS Code installer on this machine).
export const openInVSCode = async (uploadId, path, line) => {
  const res = await getAbsPath(uploadId, path);
  if (res.error || !res.abs_path) return res;
  const cleanPath = res.abs_path.replace(/\\/g, "/");
  window.location.href = `vscode://file/${cleanPath}${line ? `:${line}` : ""}`;
  return res;
};

export const reanalyzeFile = (uploadId, userId, userName, path, content) =>
  post(`/upload/${uploadId}/reanalyze-file`, { user_id: userId, user_name: userName, path, content });

export const reanalyzeUpload = (uploadId, userId, userName) =>
  post(`/upload/${uploadId}/reanalyze`, { user_id: userId, user_name: userName });

export const getFileActivity = (uploadId, path) =>
  get(`/upload/${uploadId}/activity${path ? `?path=${encodeURIComponent(path)}` : ""}`);

// ── History ─────────────────────────────────────────────────────────────────
export const getHistory = (userId, filters = {}) => {
  const params = new URLSearchParams({ user_id: userId, team_id: getActiveTeamId(), ...filters });
  return get(`/history?${params}`);
};

export const getHistoryStats = (userId) => {
  const params = new URLSearchParams({ user_id: userId, team_id: getActiveTeamId() });
  return get(`/history/stats?${params}`);
};

export const deleteHistory = (historyId) => del(`/history/${historyId}`);

export const toggleStar = (historyId) =>
  put(`/history/${historyId}/star`, {});

export const renameHistory = (historyId, filename) =>
  put(`/history/${historyId}/rename`, { filename });

export const assignHistoryTeam = (historyId, userId, teamId) =>
  put(`/history/${historyId}/assign-team`, { user_id: userId, team_id: teamId || null });

// ── Deleted Files (trash) ──────────────────────────────────────────────────
export const getDeletedHistory = (userId) => {
  const params = new URLSearchParams({ user_id: userId, team_id: getActiveTeamId() });
  return get(`/history/deleted?${params}`);
};

export const restoreHistory = (historyId) => post(`/history/${historyId}/restore`, {});

export const permanentDeleteHistory = (historyId) => del(`/history/${historyId}/permanent`);

export const emptyTrash = (userId) =>
  post("/history/empty-trash", { user_id: userId, team_id: getActiveTeamId() });

// ── Settings ─────────────────────────────────────────────────────────────────
export const getProfile = (userId) =>
  get(`/settings/profile?user_id=${userId}`);

export const updateProfile = (userId, data) =>
  put("/settings/profile", { user_id: userId, ...data });

export const updatePassword = (userId, currentPassword, newPassword) =>
  put("/settings/password", {
    user_id: userId,
    current_password: currentPassword,
    new_password: newPassword,
  });

export const getClaudeMode = (userId) =>
  get(`/settings/claude-mode?user_id=${userId}`);

export const setClaudeMode = (userId, enabled) =>
  put("/settings/claude-mode", { user_id: userId, claude_mode: enabled });

export const getThemePref = (userId) =>
  get(`/settings/theme?user_id=${userId}`);

export const setThemePref = (userId, theme) =>
  put("/settings/theme", { user_id: userId, theme });

export const getFileSupport = () => get("/settings/file-support");

export const getLegal = () => get("/settings/legal");

// ── Team / Projects (a user can belong to many) ────────────────────────────
export const getMyTeams = (userId) =>
  get(`/team/my-teams?user_id=${userId}`);

export const getTeamInfo = (userId, teamId) =>
  get(`/team/info?user_id=${userId}&team_id=${teamId}`);

export const createTeam = (userId, teamName) =>
  post("/team/create", { user_id: userId, team_name: teamName });

export const inviteTeamMember = (userId, teamId, email) =>
  post("/team/invite", { user_id: userId, team_id: teamId, email });

export const getMyInvites = (userId) =>
  get(`/team/invites?user_id=${userId}`);

export const respondToInvite = (userId, inviteId, accept) =>
  post(`/team/invites/${inviteId}/respond`, { user_id: userId, accept });

export const removeTeamMember = (userId, teamId, memberId) =>
  del(`/team/members/${memberId}?user_id=${userId}&team_id=${teamId}`);

export const leaveTeam = (userId, teamId) =>
  post("/team/leave", { user_id: userId, team_id: teamId });

// ── Notifications ───────────────────────────────────────────────────────────
export const getNotifications = (userId, limit = 20) =>
  get(`/notifications?user_id=${userId}&limit=${limit}`);

export const markNotificationRead = (notifId) =>
  post(`/notifications/${notifId}/read`, {});

export const markAllNotificationsRead = (userId) =>
  post("/notifications/read-all", { user_id: userId });

// ── Notes & Comments (scoped to the active project, real-time via polling) ──
export const getNotes = (userId) => {
  const params = new URLSearchParams({ user_id: userId, team_id: getActiveTeamId() });
  return get(`/notes?${params}`);
};

export const createNote = (userId, data) =>
  post("/notes", { user_id: userId, team_id: getActiveTeamId(), ...data });

export const replyToNote = (noteId, userId, content) =>
  post(`/notes/${noteId}/reply`, { user_id: userId, content });

export const updateNote = (noteId, data) => put(`/notes/${noteId}`, data);

export const togglePinNote = (noteId) => put(`/notes/${noteId}/pin`, {});

export const deleteNote = (noteId) => del(`/notes/${noteId}`);

// ── Bug Plus (subscription) ──────────────────────────────────────────────────
export const getCountry = () => localStorage.getItem("billing_country") || "US";
export const setCountry = (code) => localStorage.setItem("billing_country", code);

export const getPlans = (country) => get(`/billing/plans?country=${country}`);

export const getBillingStatus = (userId) => get(`/billing/status?user_id=${userId}`);

export const createCheckoutSession = (userId, plan, country) =>
  post("/billing/create-checkout-session", { user_id: userId, plan, country });

export const verifyCheckoutSession = (sessionId, userId) =>
  get(`/billing/verify-session?session_id=${sessionId}&user_id=${userId}`);

// ── Avatar ──────────────────────────────────────────────────────────────────
export const getAvatarFullUrl = (avatarUrl) =>
  avatarUrl ? `${BASE.replace("/api", "")}${avatarUrl}` : "";

export const uploadAvatar = (userId, file) => {
  const form = new FormData();
  form.append("user_id", userId);
  form.append("file", file);
  return fetch(`${BASE}/settings/avatar`, { method: "POST", body: form }).then((r) => r.json());
};
