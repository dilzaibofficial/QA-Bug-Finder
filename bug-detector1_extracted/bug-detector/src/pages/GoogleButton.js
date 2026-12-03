import { useEffect, useRef, useState } from "react";

const CLIENT_ID = process.env.REACT_APP_GOOGLE_CLIENT_ID || "";
export const GOOGLE_ENABLED = !!CLIENT_ID;

let gisScriptPromise = null;
function loadGis() {
  if (gisScriptPromise) return gisScriptPromise;
  gisScriptPromise = new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) { resolve(); return; }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Google Identity Services"));
    document.head.appendChild(script);
  });
  return gisScriptPromise;
}

// Renders Google's own "Sign in with Google" button (via Google Identity
// Services) and hands the resulting ID token credential up to the caller,
// which POSTs it to /api/auth/google for server-side verification. Renders
// nothing at all when no client ID is configured, rather than a fake/dead button.
function GoogleButton({ onCredential, theme = "light", text = "continue_with" }) {
  const boxRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;
    loadGis()
      .then(() => {
        if (cancelled) return;
        window.google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: (response) => onCredential(response.credential),
        });
        setReady(true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready || !boxRef.current || !window.google) return;

    const render = () => {
      const parent = boxRef.current?.parentElement;
      const w = parent ? Math.min(400, Math.max(220, Math.round(parent.clientWidth))) : 340;
      boxRef.current.innerHTML = "";
      window.google.accounts.id.renderButton(boxRef.current, {
        type: "standard",
        theme: theme === "dark" ? "filled_black" : "outline",
        size: "large",
        shape: "pill",
        text,
        width: w,
      });
    };

    render();
    window.addEventListener("resize", render);
    return () => window.removeEventListener("resize", render);
  }, [ready, theme, text]);

  if (!CLIENT_ID) return null;

  return <div className="google-btn-box" ref={boxRef} />;
}

export default GoogleButton;
