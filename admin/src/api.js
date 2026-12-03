// Set VITE_API_BASE in a .env file (or the host's env config) to point at a
// deployed backend — falls back to localhost for local dev.
const BASE = `${import.meta.env.VITE_API_BASE || "http://localhost:5000"}/api`;

const adminId = () => localStorage.getItem("admin_id") || "";

const withAdmin = (params = {}) => new URLSearchParams({ ...params, admin_id: adminId() }).toString();

const get = (url) => fetch(`${BASE}${url}`).then((r) => r.json());

const post = (url, body) =>
  fetch(`${BASE}${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, admin_id: adminId() }),
  }).then((r) => r.json());

const put = (url, body) =>
  fetch(`${BASE}${url}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, admin_id: adminId() }),
  }).then((r) => r.json());

const del = (url) =>
  fetch(`${BASE}${url}?admin_id=${adminId()}`, { method: "DELETE" }).then((r) => r.json());

// ── Auth ──────────────────────────────────────────────────────────────────
export const adminLogin = (email, password) =>
  fetch(`${BASE}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).then((r) => r.json());

export const getAdminId = adminId;
export const setAdminSession = (admin) => {
  localStorage.setItem("admin_id", admin.id);
  localStorage.setItem("admin_name", admin.name || "");
  localStorage.setItem("admin_email", admin.email || "");
  localStorage.setItem("admin_avatar", admin.avatar_url || "");
};
export const clearAdminSession = () => {
  localStorage.removeItem("admin_id");
  localStorage.removeItem("admin_name");
  localStorage.removeItem("admin_email");
  localStorage.removeItem("admin_avatar");
};
export const getAdminName = () => localStorage.getItem("admin_name") || "Admin";
export const getAdminAvatar = () => localStorage.getItem("admin_avatar") || "";
export const getAvatarFullUrl = (avatarUrl) =>
  avatarUrl ? `${BASE.replace("/api", "")}${avatarUrl}` : "";

// ── Dashboard ─────────────────────────────────────────────────────────────
export const getStats = () => get(`/admin/stats?${withAdmin()}`);

// ── Users ─────────────────────────────────────────────────────────────────
export const getUsers = (params) => get(`/admin/users?${withAdmin(params)}`);
export const getUser = (id) => get(`/admin/users/${id}?${withAdmin()}`);
export const createUser = (data) => post("/admin/users", data);
export const updateUser = (id, data) => put(`/admin/users/${id}`, data);
export const deleteUser = (id) => del(`/admin/users/${id}`);

// ── Teams ─────────────────────────────────────────────────────────────────
export const getTeams = (params) => get(`/admin/teams?${withAdmin(params)}`);
export const getTeam = (id) => get(`/admin/teams/${id}?${withAdmin()}`);
export const updateTeam = (id, data) => put(`/admin/teams/${id}`, data);
export const deleteTeam = (id) => del(`/admin/teams/${id}`);

// ── Subscriptions / Payments ─────────────────────────────────────────────
export const getSubscriptions = (params) => get(`/admin/subscriptions?${withAdmin(params)}`);
export const grantSubscription = (data) => post("/admin/subscriptions", data);
export const updateSubscription = (id, data) => put(`/admin/subscriptions/${id}`, data);
export const deleteSubscription = (id) => del(`/admin/subscriptions/${id}`);

// ── Chat moderation ───────────────────────────────────────────────────────
export const getChannels = () => get(`/admin/channels?${withAdmin()}`);
export const deleteChannel = (id) => del(`/admin/channels/${encodeURIComponent(id)}`);
export const getMessages = (channelId) => get(`/admin/messages?${withAdmin({ channel_id: channelId })}`);
export const deleteMessage = (id) => del(`/admin/messages/${id}`);

// ── Files / Uploads ───────────────────────────────────────────────────────
export const getUploads = (params) => get(`/admin/uploads?${withAdmin(params)}`);
export const getUploadDetail = (id) => get(`/admin/uploads/${id}?${withAdmin()}`);
export const deleteUpload = (id) => del(`/admin/uploads/${id}`);

// ── Notifications (shared with the main app's endpoints — an admin is a
// user too, so these already work against admin_id as a user_id) ─────────
export const getNotifications = (limit = 20) =>
  get(`/notifications?user_id=${adminId()}&limit=${limit}`);
export const markNotificationRead = (notifId) => post(`/notifications/${notifId}/read`, {});
export const markAllNotificationsRead = () => post("/notifications/read-all", { user_id: adminId() });
