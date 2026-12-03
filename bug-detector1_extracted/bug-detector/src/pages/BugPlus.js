import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Sidebar from "./Sidebar";
import VerifiedBadge from "./VerifiedBadge";
import {
  getPlans, getBillingStatus, createCheckoutSession, verifyCheckoutSession,
  getCountry, setCountry,
} from "../api";
import "./bugplus.css";
import { FaCrown, FaProjectDiagram, FaRobot, FaCheckCircle, FaTimes, FaMagic } from "react-icons/fa";

const COUNTRIES = [
  { code: "US", name: "United States" },
  { code: "PK", name: "Pakistan" },
  { code: "GB", name: "United Kingdom" },
  { code: "CA", name: "Canada" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "IN", name: "India" },
  { code: "AU", name: "Australia" },
];

const FEATURES = [
  { icon: <FaProjectDiagram />, text: "Unlimited Projects" },
  { icon: <FaRobot />, text: "Claude AI Enhanced Analysis" },
  { icon: <FaMagic />, text: "AI Bug Fixer" },
  { icon: <FaCheckCircle />, text: "Blue Verified Badge" },
];

function formatExpiry(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { day: "2-digit", month: "long", year: "numeric" });
}

function BugPlus() {
  const location = useLocation();
  const navigate = useNavigate();
  const userId = localStorage.getItem("user_id") || "";

  const [country, setCountryState] = useState(getCountry());
  const [plans, setPlans] = useState([]);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [subscribing, setSubscribing] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [toast, setToast] = useState(null);

  const reason = location.state?.reason;

  const loadEverything = () => {
    Promise.all([getPlans(country), getBillingStatus(userId)]).then(([p, s]) => {
      setPlans(p.plans || []);
      setStatus(s);
      setLoading(false);
    });
  };

  useEffect(() => {
    loadEverything();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const sessionId = params.get("session_id");
    const cancelled = params.get("checkout");

    if (sessionId) {
      setVerifying(true);
      verifyCheckoutSession(sessionId, userId).then((res) => {
        setVerifying(false);
        if (res.success) {
          setToast({ ok: true, text: `Welcome to Bug Plus! Active until ${formatExpiry(res.expires_at)}.` });
          loadEverything();
        } else {
          setToast({ ok: false, text: res.message || "Payment could not be verified." });
        }
        navigate("/bug-plus", { replace: true });
      });
    } else if (cancelled) {
      setToast({ ok: false, text: "Checkout cancelled — no charge was made." });
      navigate("/bug-plus", { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCountryChange = (code) => {
    setCountry(code);
    setCountryState(code);
  };

  const handleSubscribe = async (planKey) => {
    setSubscribing(planKey);
    const res = await createCheckoutSession(userId, planKey, country);
    if (res.url) {
      window.location.href = res.url; // hand off to Stripe's hosted checkout
    } else {
      setSubscribing(null);
      setToast({ ok: false, text: res.error || "Could not start checkout." });
    }
  };

  return (
    <Sidebar>
      <div className="bugplus-page">
        <div className="bugplus-header">
          <div className="bugplus-header-icon"><FaCrown /></div>
          <div>
            <h1>Bug Plus</h1>
            <p>Unlock unlimited projects, Claude AI enhanced analysis, the AI Bug Fixer, and a verified badge.</p>
          </div>
        </div>

        {reason && !status?.subscribed && (
          <div className="bugplus-reason-banner">
            {reason === "project_limit"
              ? "Free accounts can own 1 project. Upgrade to Bug Plus to create more."
              : reason === "ai_fixer"
                ? "AI Bug Fixer is a Bug Plus feature. Upgrade to let Claude fix the bugs in your files for you."
                : "Claude AI Enhanced Analysis is a Bug Plus feature."}
          </div>
        )}

        {toast && (
          <div className={`bugplus-toast ${toast.ok ? "ok" : "err"}`}>
            {toast.text}
            <button onClick={() => setToast(null)}><FaTimes /></button>
          </div>
        )}

        {verifying && <div className="bugplus-verifying">Confirming your payment…</div>}

        {loading ? (
          <p style={{ color: "#94a3b8" }}>Loading…</p>
        ) : status?.subscribed ? (
          <div className="bugplus-status-card">
            <div className="bugplus-status-icon"><FaCrown /></div>
            <div className="bugplus-status-text">
              <h2>
                You're on Bug Plus <VerifiedBadge size={18} />
              </h2>
              <p>Your subscription is active until <strong>{formatExpiry(status.expires_at)}</strong>.</p>
            </div>
          </div>
        ) : (
          <>
            <div className="bugplus-country-row">
              <label>Billing country</label>
              <select value={country} onChange={(e) => handleCountryChange(e.target.value)}>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </select>
            </div>

            <div className="bugplus-features-strip">
              {FEATURES.map((f) => (
                <div key={f.text} className="bugplus-feature-pill">
                  {f.icon} {f.text}
                </div>
              ))}
            </div>

            <div className="bugplus-plans">
              {plans.map((p) => (
                <div className={`bugplus-plan-card ${p.key === "12m" ? "best" : ""}`} key={p.key}>
                  {p.key === "12m" && <div className="bugplus-best-badge">Best Value</div>}
                  <h3>{p.label}</h3>
                  <div className="bugplus-price">
                    <span className="bugplus-symbol">{p.symbol}</span>
                    <span className="bugplus-amount">{p.price}</span>
                  </div>
                  <p className="bugplus-per">one-time, covers {p.months} month{p.months > 1 ? "s" : ""}</p>
                  <button
                    className="bugplus-subscribe-btn"
                    disabled={subscribing === p.key}
                    onClick={() => handleSubscribe(p.key)}
                  >
                    {subscribing === p.key ? "Redirecting…" : "Subscribe"}
                  </button>
                </div>
              ))}
            </div>

            <p className="bugplus-secure-note">🔒 Secure checkout powered by Stripe. Test mode — no real charge.</p>
          </>
        )}
      </div>
    </Sidebar>
  );
}

export default BugPlus;
