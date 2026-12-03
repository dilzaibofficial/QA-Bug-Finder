import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { FaEye, FaEyeSlash, FaShieldAlt, FaRocket, FaArrowRight } from "react-icons/fa";
import { login, signup, googleLogin, getThemePref } from "../api";
import { applyTheme, getStoredTheme } from "../theme";
import { socket } from "../socket";
import GoogleButton, { GOOGLE_ENABLED } from "./GoogleButton";
import BuggyBot from "./BuggyBot";
import "./authpage.css";

function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentTheme = getStoredTheme();

  const [isLogin, setIsLogin] = useState(location.state?.mode !== "signup");

  // ── login state ──
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  // ── signup state ──
  const [name, setName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPass, setSignupPass] = useState("");
  const [showSignupPass, setShowSignupPass] = useState(false);
  const [signupError, setSignupError] = useState("");
  const [signupLoading, setSignupLoading] = useState(false);

  const finishAuth = (res) => {
    localStorage.setItem("user_id", res.id);
    localStorage.setItem("user_name", res.name);
    localStorage.setItem("user_email", res.email);
    getThemePref(res.id).then((t) => !t.error && applyTheme(t.theme));
    socket.emit("join_user", { user_id: res.id });
    navigate("/dashboard");
  };

  const handleLogin = async () => {
    if (!loginEmail || !loginPass) { setLoginError("Please enter email and password"); return; }
    setLoginLoading(true); setLoginError("");
    try {
      const res = await login(loginEmail, loginPass);
      if (res.error) setLoginError(res.error);
      else finishAuth(res);
    } catch {
      setLoginError("Server error. Make sure the backend is running.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignup = async () => {
    if (!name || !signupEmail || !signupPass) { setSignupError("Please fill all fields"); return; }
    setSignupLoading(true); setSignupError("");
    try {
      const res = await signup(name, signupEmail, signupPass);
      if (res.error) setSignupError(res.error);
      else finishAuth(res);
    } catch {
      setSignupError("Server error. Make sure the backend is running.");
    } finally {
      setSignupLoading(false);
    }
  };

  const handleGoogleCredential = async (credential) => {
    setLoginError(""); setSignupError("");
    const res = await googleLogin(credential);
    if (res.error) {
      isLogin ? setLoginError(res.error) : setSignupError(res.error);
    } else {
      finishAuth(res);
    }
  };

  return (
    <div className="auth-page">
      <div className={`auth-card ${!isLogin ? "signup-active" : ""}`}>

        {/* ================= LOGIN + SIGNUP ================= */}
        <div className="forms-container">
          <div className="form-slider">

            {/* LOGIN */}
            <div className="form-box">
              <div className="form-content">
                <img src="/logo192.png" alt="Bug Detector" className="auth-logo" />

                <h1>Welcome back</h1>
                <p className="subtitle">Sign in to continue to Bug Detector</p>

                {loginError && <div className="auth-error">{loginError}</div>}

                <div className="input-group">
                  <label>Email address</label>
                  <input
                    className="input"
                    type="email"
                    placeholder="you@example.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                  />
                </div>

                <div className="input-group">
                  <div className="password-row">
                    <label>Password</label>
                    <button type="button" className="forgot" onClick={() => navigate("/forgot")}>
                      Forgot password?
                    </button>
                  </div>
                  <div className="input-with-icon">
                    <input
                      className="input"
                      type={showLoginPass ? "text" : "password"}
                      placeholder="Enter your password"
                      value={loginPass}
                      onChange={(e) => setLoginPass(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                    />
                    <span className="input-icon-btn" onClick={() => setShowLoginPass(!showLoginPass)}>
                      {showLoginPass ? <FaEyeSlash /> : <FaEye />}
                    </span>
                  </div>
                </div>

                <button className="main-btn" onClick={handleLogin} disabled={loginLoading}>
                  {loginLoading ? "Signing in…" : "Sign In"}
                  <span>→</span>
                </button>

                {GOOGLE_ENABLED && (
                  <>
                    <div className="divider">OR</div>
                    <GoogleButton onCredential={handleGoogleCredential} theme={currentTheme} />
                  </>
                )}

                <div className="switch-text">
                  Don't have an account?
                  <button type="button" onClick={() => setIsLogin(false)}>Create account</button>
                </div>
              </div>
            </div>

            {/* SIGNUP */}
            <div className="form-box">
              <div className="form-content">
                <img src="/logo192.png" alt="Bug Detector" className="auth-logo" />

                <h1>Create account</h1>
                <p className="subtitle">Start detecting bugs with AI, in minutes</p>

                {signupError && <div className="auth-error">{signupError}</div>}

                <div className="input-group">
                  <label>Full name</label>
                  <input
                    className="input"
                    type="text"
                    placeholder="John Doe"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="input-group">
                  <label>Email address</label>
                  <input
                    className="input"
                    type="email"
                    placeholder="you@example.com"
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                  />
                </div>

                <div className="input-group">
                  <label>Password</label>
                  <div className="input-with-icon">
                    <input
                      className="input"
                      type={showSignupPass ? "text" : "password"}
                      placeholder="Create a password"
                      value={signupPass}
                      onChange={(e) => setSignupPass(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSignup()}
                    />
                    <span className="input-icon-btn" onClick={() => setShowSignupPass(!showSignupPass)}>
                      {showSignupPass ? <FaEyeSlash /> : <FaEye />}
                    </span>
                  </div>
                </div>

                <button className="main-btn" onClick={handleSignup} disabled={signupLoading}>
                  {signupLoading ? "Creating…" : "Create Account"}
                  <span>→</span>
                </button>

                {GOOGLE_ENABLED && (
                  <>
                    <div className="divider">OR</div>
                    <GoogleButton onCredential={handleGoogleCredential} theme={currentTheme} text="signup_with" />
                  </>
                )}

                <div className="switch-text">
                  Already have an account?
                  <button type="button" onClick={() => setIsLogin(true)}>Sign in</button>
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* ================= WELCOME PANEL ================= */}
        <div className="welcome-panel">
          <div className="circle circle-1"></div>
          <div className="circle circle-2"></div>
          <div className="circle circle-3"></div>

          <div className="panel-content">
            <div className="panel-inner">
              <div className="spark">{isLogin ? <FaShieldAlt /> : <FaRocket />}</div>

              <h2>
                {isLogin ? "Detect bugs before your users do." : "Join the AI-powered QA platform."}
              </h2>

              <p>
                {isLogin
                  ? "Sign in to pick up right where you left off — uploads, reports, and your team are all here."
                  : "Create your account and start catching bugs with AI-assisted detection in minutes."}
              </p>

              <button className="panel-btn" onClick={() => setIsLogin(!isLogin)}>
                {isLogin ? "Create an account" : "Back to sign in"}
                <span><FaArrowRight /></span>
              </button>

              <div className="dots">
                <span className={`dot ${isLogin ? "active" : ""}`}></span>
                <span className={`dot ${!isLogin ? "active" : ""}`}></span>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* floating assistant — works without an account */}
      <BuggyBot />
    </div>
  );
}

export default AuthPage;
