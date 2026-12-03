import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  FiUsers, FiBriefcase, FiUpload, FiMessageSquare, FiCreditCard,
} from "react-icons/fi";
import { FaBug } from "react-icons/fa";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { getStats } from "../api";
import "../components/Pages.css";

const CARD_DEFS = [
  { key: "total_users", label: "Total Users", icon: <FiUsers />, color: "#6366f1" },
  { key: "total_teams", label: "Teams & Projects", icon: <FiBriefcase />, color: "#22c55e" },
  { key: "active_subscriptions", label: "Active Bug Plus", icon: <FiCreditCard />, color: "#f59e0b" },
  { key: "total_uploads", label: "Files Uploaded", icon: <FiUpload />, color: "#38bdf8" },
  { key: "total_bugs", label: "Bugs Detected", icon: <FaBug />, color: "#ef4444" },
  { key: "total_messages", label: "Chat Messages", icon: <FiMessageSquare />, color: "#a855f7" },
];

const CURRENCY_SYMBOL = { usd: "$", pkr: "Rs " };

function Dashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = () => getStats().then((res) => !res.error && setStats(res)).finally(() => setLoading(false));
    load();
    const id = setInterval(() => load(), 8000);
    return () => clearInterval(id);
  }, []);

  const chartData = stats
    ? Object.entries(stats.signups_by_day || {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date: date.slice(5), signups: count }))
    : [];

  if (loading) return <p className="page-loading">Loading dashboard…</p>;

  return (
    <div>
      <motion.div
        className="page-stat-strip"
        initial="hidden"
        animate="show"
        variants={{ show: { transition: { staggerChildren: 0.06 } } }}
      >
        {CARD_DEFS.map((c) => (
          <motion.div
            key={c.key}
            className="glass stat-card"
            variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            whileHover={{ y: -3 }}
          >
            <div className="stat-card-icon" style={{ background: `${c.color}22`, color: c.color }}>
              {c.icon}
            </div>
            <div>
              <div className="stat-card-value">{stats?.[c.key] ?? 0}</div>
              <div className="stat-card-label">{c.label}</div>
            </div>
          </motion.div>
        ))}
      </motion.div>

      <div className="dash-grid">
        <motion.div
          className="glass"
          style={{ padding: 22 }}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, duration: 0.4 }}
        >
          <h3 style={{ margin: "0 0 4px", fontSize: 15 }}>Signups — last 14 days</h3>
          <p className="modal-sub" style={{ margin: "0 0 16px" }}>New user registrations</p>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer>
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="signupGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22c55e" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="#22c55e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="date" stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} width={28} />
                <Tooltip
                  contentStyle={{
                    background: "rgba(15,23,42,0.92)", border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 10, fontSize: 12,
                  }}
                />
                <Area type="monotone" dataKey="signups" stroke="#22c55e" strokeWidth={2} fill="url(#signupGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        <motion.div
          className="glass"
          style={{ padding: 22 }}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.32, duration: 0.4 }}
        >
          <h3 style={{ margin: "0 0 4px", fontSize: 15 }}>Revenue</h3>
          <p className="modal-sub" style={{ margin: "0 0 16px" }}>All-time, by currency</p>
          {Object.keys(stats?.revenue_by_currency || {}).length === 0 && (
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>No payments yet.</p>
          )}
          {Object.entries(stats?.revenue_by_currency || {}).map(([cur, amount]) => (
            <div
              key={cur}
              style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                padding: "12px 0", borderBottom: "1px solid var(--glass-border)",
              }}
            >
              <span style={{ color: "var(--text-secondary)", fontSize: 13, textTransform: "uppercase" }}>{cur}</span>
              <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: "#4ade80" }}>
                {CURRENCY_SYMBOL[cur] || ""}{amount}
              </span>
            </div>
          ))}
        </motion.div>
      </div>
    </div>
  );
}

export default Dashboard;
