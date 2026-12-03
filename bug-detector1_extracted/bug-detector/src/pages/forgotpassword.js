import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { FaEye, FaEyeSlash, FaCheckCircle, FaArrowLeft } from "react-icons/fa";
import { forgotPassword, verifyOtp, resetPassword } from "../api";
import "./authpage.css";
import "./forgotpassword.css";
import BuggyBot from "./BuggyBot";

function ForgotPassword() {
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [devOtp, setDevOtp] = useState("");

  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [timer, setTimer] = useState(60);

  const [newPass, setNewPass] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [showPass, setShowPass] = useState(false);

  const otpRefs = useRef([]);

  useEffect(() => {
    if (step === 2 && timer > 0) {
      const t = setTimeout(() => setTimer((s) => s - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [timer, step]);

  // STEP 1 — request a code
  const handleSend = async () => {
    if (!email) { setError("Please enter your email"); return; }
    setLoading(true); setError("");
    const res = await forgotPassword(email);
    setLoading(false);
    if (res.error) {
      setError(res.error);
    } else {
      setDevOtp(res.email_sent ? "" : res.otp || "");
      setOtp(["", "", "", "", "", ""]);
      setTimer(60);
      setStep(2);
    }
  };

  // STEP 2 — verify the code
  const handleOtpChange = (value, index) => {
    if (!/^\d?$/.test(value)) return;
    const next = [...otp];
    next[index] = value;
    setOtp(next);
    setError("");
    if (value && index < 5) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (e, index) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) otpRefs.current[index - 1]?.focus();
  };

  const verifyCode = async () => {
    const code = otp.join("");
    if (code.length !== 6) { setError("Enter the full 6-digit code"); return; }
    setLoading(true); setError("");
    const res = await verifyOtp(email, code);
    setLoading(false);
    if (res.error) setError(res.error);
    else setStep(3);
  };

  const resendCode = async () => {
    setLoading(true); setError("");
    const res = await forgotPassword(email);
    setLoading(false);
    if (res.error) { setError(res.error); return; }
    setDevOtp(res.email_sent ? "" : res.otp || "");
    setOtp(["", "", "", "", "", ""]);
    setTimer(60);
    otpRefs.current[0]?.focus();
  };

  // STEP 3 — set the new password
  const handleReset = async () => {
    if (newPass.length < 6) { setError("Password must be at least 6 characters"); return; }
    if (newPass !== confirmPass) { setError("Passwords do not match"); return; }
    setLoading(true); setError("");
    const res = await resetPassword(email, newPass);
    setLoading(false);
    if (res.error) setError(res.error);
    else setStep(4);
  };

  return (
    <div className="auth-page">
      <div className="forgot-card">
        <button type="button" className="back-top" onClick={() => navigate("/")}>
          <FaArrowLeft /> Back to Sign In
        </button>

        <img src="/logo192.png" alt="Bug Detector" className="auth-logo" />
        <h1>Reset your password</h1>
        <p className="subtitle">
          {step === 1 && "Enter the email on your account and we'll send you a reset code."}
          {step === 2 && <>We sent a 6-digit code to <strong>{email}</strong></>}
          {step === 3 && "Choose a new password for your account."}
          {step === 4 && "Your password has been changed."}
        </p>

        {error && <div className="auth-error">{error}</div>}
        {step === 2 && devOtp && (
          <div className="auth-hint">Email isn't configured on the server — your code is <strong>{devOtp}</strong></div>
        )}

        {step === 1 && (
          <>
            <div className="input-group">
              <label>Email address</label>
              <input
                className="input"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(""); }}
                onKeyDown={(e) => e.key === "Enter" && handleSend()}
              />
            </div>
            <button className="main-btn" onClick={handleSend} disabled={loading}>
              {loading ? "Sending…" : "Send Code"}
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <div className="otp-box">
              {otp.map((digit, i) => (
                <input
                  key={i}
                  ref={(el) => (otpRefs.current[i] = el)}
                  type="text"
                  inputMode="numeric"
                  maxLength="1"
                  value={digit}
                  onChange={(e) => handleOtpChange(e.target.value, i)}
                  onKeyDown={(e) => handleOtpKeyDown(e, i)}
                />
              ))}
            </div>

            <button className="main-btn" onClick={verifyCode} disabled={loading}>
              {loading ? "Verifying…" : "Verify Code"}
            </button>

            <div className="helper-text">
              {timer > 0 ? (
                <span>Resend code in {timer}s</span>
              ) : (
                <span className="resend" onClick={resendCode}>Didn't receive it? Resend code</span>
              )}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="input-group">
              <label>New password</label>
              <div className="input-with-icon">
                <input
                  className="input"
                  type={showPass ? "text" : "password"}
                  placeholder="At least 6 characters"
                  value={newPass}
                  onChange={(e) => { setNewPass(e.target.value); setError(""); }}
                />
                <span className="input-icon-btn" onClick={() => setShowPass(!showPass)}>
                  {showPass ? <FaEyeSlash /> : <FaEye />}
                </span>
              </div>
            </div>
            <div className="input-group">
              <label>Confirm new password</label>
              <input
                className="input"
                type={showPass ? "text" : "password"}
                placeholder="Re-enter password"
                value={confirmPass}
                onChange={(e) => { setConfirmPass(e.target.value); setError(""); }}
                onKeyDown={(e) => e.key === "Enter" && handleReset()}
              />
            </div>
            <button className="main-btn" onClick={handleReset} disabled={loading}>
              {loading ? "Resetting…" : "Reset Password"}
            </button>
          </>
        )}

        {step === 4 && (
          <>
            <div className="forgot-success">
              <FaCheckCircle />
              <span>Password reset successful</span>
            </div>
            <button className="main-btn" onClick={() => navigate("/")}>
              Go to Login
            </button>
          </>
        )}

        {step < 4 && (
          <div className="step-dots">
            <span className={`dot ${step >= 1 ? "active" : ""}`}></span>
            <span className={`dot ${step >= 2 ? "active" : ""}`}></span>
            <span className={`dot ${step >= 3 ? "active" : ""}`}></span>
          </div>
        )}
      </div>

      <BuggyBot />
    </div>
  );
}

export default ForgotPassword;
