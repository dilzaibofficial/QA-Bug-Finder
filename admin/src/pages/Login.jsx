import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { FiLock, FiMail, FiEye, FiEyeOff, FiShield } from "react-icons/fi";
import { adminLogin, setAdminSession } from "../api";
import "./Login.css";

function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    const res = await adminLogin(email, password);
    setLoading(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setAdminSession(res);
    navigate("/", { replace: true });
  };

  return (
    <div className="login-screen">
      <motion.div
        className="login-orb login-orb-1"
        animate={{ y: [0, 30, 0], x: [0, 20, 0] }}
        transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="login-orb login-orb-2"
        animate={{ y: [0, -25, 0], x: [0, -15, 0] }}
        transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
      />

      <motion.form
        className="glass-strong login-card"
        onSubmit={handleSubmit}
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      >
        <motion.div
          className="login-badge"
          initial={{ scale: 0.6, opacity: 0, rotate: -10 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ delay: 0.15, type: "spring", stiffness: 200, damping: 14 }}
        >
          <FiShield />
        </motion.div>

        <h1>Admin Console</h1>
        <p className="login-sub">Bug Detector — control panel</p>

        {error && (
          <motion.div
            className="login-error"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
          >
            {error}
          </motion.div>
        )}

        <label className="login-field">
          <FiMail />
          <input
            type="email"
            placeholder="admin@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </label>

        <label className="login-field">
          <FiLock />
          <input
            type={showPass ? "text" : "password"}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button type="button" className="login-eye" onClick={() => setShowPass((v) => !v)}>
            {showPass ? <FiEyeOff /> : <FiEye />}
          </button>
        </label>

        <motion.button
          type="submit"
          className="btn btn-primary login-submit"
          disabled={loading}
          whileTap={{ scale: 0.97 }}
        >
          {loading ? "Signing in…" : "Sign In"}
        </motion.button>

        <p className="login-hint">Restricted to accounts with admin access.</p>
      </motion.form>
    </div>
  );
}

export default Login;
