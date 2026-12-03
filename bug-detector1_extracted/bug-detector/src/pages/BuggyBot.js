import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaPaperPlane, FaStop, FaTimes, FaRedoAlt, FaCopy, FaCheck, FaChevronDown } from "react-icons/fa";
import { streamBotChat } from "../api";
import "./buggybot.css";

/* Buggy Bot — the floating assistant on the sign-in / sign-up pages.
   • Asks a first-time visitor for their name, then answers anything about the app, bugs and files.
   • Replies stream in word-by-word (SSE). Common questions are answered by the server for free.
   • Name lives in localStorage, the conversation in sessionStorage (survives moving between
     sign-in / sign-up / forgot-password, gone when the tab closes). */

const NAME_KEY = "buggy_name";
const CHAT_KEY = "buggy_chat";
const TEASER_KEY = "buggy_teaser_seen";
const MAX_INPUT = 1200;
const MAX_NAME = 30;
const HISTORY_SENT = 6; // the server only reads the last few turns anyway — keeps requests (and costs) small

const SUGGESTIONS = [
  "What can Bug Detector do?",
  "Which file types are supported?",
  "What is Bug Plus?",
  "What does a NullPointerException mean?",
];

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const cleanName = (v) =>
  String(v || "")
    .replace(/[^\p{L}\p{N}\s'.-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME);

const welcomeFor = (name) => ({
  id: uid(),
  role: "bot",
  scripted: true,
  content: `Nice to meet you, ${name}! I can help with Bug Detector, bugs and errors, and the files you can upload. What would you like to know?`,
});

function loadChat() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CHAT_KEY) || "null");
    if (raw && Array.isArray(raw.messages)) {
      // a reply that was cut off by a page change must not stay "typing" forever
      return { open: !!raw.open, messages: raw.messages.map((m) => ({ ...m, pending: false })) };
    }
  } catch { /* ignore corrupt storage */ }
  return { open: false, messages: [] };
}

/* ── Mascot ─────────────────────────────────────────────────────────────── */
export function BuggyIcon({ size = 28 }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M17 11 13 4M31 11l4-7" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <circle cx="12.4" cy="3.6" r="2.4" fill="#22d3ee" />
      <circle cx="35.6" cy="3.6" r="2.4" fill="#22d3ee" />
      <rect x="4" y="22" width="5" height="10" rx="2.5" fill="#fff" opacity=".85" />
      <rect x="39" y="22" width="5" height="10" rx="2.5" fill="#fff" opacity=".85" />
      <rect x="8" y="11" width="32" height="30" rx="12" fill="#fff" />
      <rect x="12" y="17" width="24" height="17" rx="8" fill="#3b0f8c" />
      <circle cx="19" cy="25" r="3.1" fill="#22d3ee" />
      <circle cx="29" cy="25" r="3.1" fill="#22d3ee" />
      <path d="M20.5 30.2c1.9 1.5 5.1 1.5 7 0" stroke="#22d3ee" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/* ── Safe mini-markdown (React elements only — never innerHTML) ──────────── */
function inline(text, keyBase) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={keyBase + i} className="bb-inline-code">{part.slice(1, -1)}</code>;
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <strong key={keyBase + i}>{part.slice(2, -2)}</strong>;
    return part;
  });
}

function CodeBlock({ code, lang }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    }).catch(() => {});
  };
  return (
    <div className="bb-code">
      <div className="bb-code-bar">
        <span>{lang || "code"}</span>
        <button type="button" onClick={copy} aria-label="Copy code">
          {copied ? <><FaCheck aria-hidden="true" /> Copied</> : <><FaCopy aria-hidden="true" /> Copy</>}
        </button>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}

function Rich({ text }) {
  const nodes = [];
  const fence = /```([\w+#.-]*)[ \t]*\n?([\s\S]*?)(?:```|$)/g; // an unclosed fence (still streaming) renders as code too
  let last = 0;
  let m;
  const pushText = (chunk, key) => {
    const lines = chunk.split("\n");
    let para = [];
    let list = null;
    const flushPara = () => {
      if (para.length) {
        nodes.push(<p key={`${key}p${nodes.length}`}>{para.map((l, i) => <React.Fragment key={i}>{i > 0 && <br />}{inline(l, `${key}i${i}`)}</React.Fragment>)}</p>);
        para = [];
      }
    };
    const flushList = () => {
      if (list) {
        const Tag = list.ordered ? "ol" : "ul";
        nodes.push(<Tag key={`${key}l${nodes.length}`}>{list.items.map((it, i) => <li key={i}>{inline(it, `${key}li${i}`)}</li>)}</Tag>);
        list = null;
      }
    };
    lines.forEach((line) => {
      const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
      const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (bullet || numbered) {
        flushPara();
        const ordered = !!numbered;
        if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
        list.items.push((bullet || numbered)[1]);
      } else if (!line.trim()) {
        flushPara(); flushList();
      } else {
        flushList(); para.push(line);
      }
    });
    flushPara(); flushList();
  };
  while ((m = fence.exec(text)) !== null) {
    if (m.index > last) pushText(text.slice(last, m.index), `t${last}`);
    nodes.push(<CodeBlock key={`c${m.index}`} lang={m[1]} code={m[2].replace(/\n$/, "")} />);
    last = m.index + m[0].length;
    if (m[0].length === 0) fence.lastIndex++;
  }
  if (last < text.length) pushText(text.slice(last), `t${last}`);
  return <>{nodes}</>;
}

/* ── Widget ──────────────────────────────────────────────────────────────── */
export default function BuggyBot() {
  const initial = useRef(loadChat()).current;
  const [open, setOpen] = useState(initial.open);
  const [name, setName] = useState(() => cleanName(localStorage.getItem(NAME_KEY)));
  const [messages, setMessages] = useState(initial.messages);
  const [input, setInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [showTeaser, setShowTeaser] = useState(false);
  const [atBottom, setAtBottom] = useState(true);

  const listRef = useRef(null);
  const inputRef = useRef(null);
  const nameRef = useRef(null);
  const launcherRef = useRef(null);
  const abortRef = useRef(null);
  const stickRef = useRef(true);
  const bufferRef = useRef({ id: null, text: "" });
  const rafRef = useRef(0);
  const wasOpen = useRef(open);

  // persist the conversation for this tab
  useEffect(() => {
    try { sessionStorage.setItem(CHAT_KEY, JSON.stringify({ open, messages: messages.slice(-40) })); } catch { /* storage full/blocked */ }
  }, [open, messages]);

  // one-time friendly nudge a few seconds after the page loads
  useEffect(() => {
    if (open || sessionStorage.getItem(TEASER_KEY)) return undefined;
    const show = setTimeout(() => setShowTeaser(true), 3000);
    const hide = setTimeout(() => { setShowTeaser(false); sessionStorage.setItem(TEASER_KEY, "1"); }, 12000);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [open]);

  // abort an in-flight reply if the widget unmounts (e.g. the visitor signs in)
  useEffect(() => () => { abortRef.current?.abort(); cancelAnimationFrame(rafRef.current); }, []);

  // focus handling: into the panel on open, back to the launcher on close
  useEffect(() => {
    if (open) {
      const t = setTimeout(() => (name ? inputRef.current : nameRef.current)?.focus(), 80);
      return () => clearTimeout(t);
    }
    if (wasOpen.current) launcherRef.current?.focus();
    return undefined;
  }, [open, name]);
  useEffect(() => { wasOpen.current = open; }, [open]);

  // Escape closes the chat
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // keep the newest text in view while streaming — unless the visitor scrolled up to read
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, open, name]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickRef.current = near;
    setAtBottom(near);
  };

  const scrollToEnd = () => {
    const el = listRef.current;
    if (el) { el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); stickRef.current = true; }
  };

  const openChat = () => {
    setShowTeaser(false);
    sessionStorage.setItem(TEASER_KEY, "1");
    setOpen(true);
  };

  const submitName = (e) => {
    e.preventDefault();
    const n = cleanName(nameInput);
    if (!n) return;
    localStorage.setItem(NAME_KEY, n);
    setName(n);
    setMessages([welcomeFor(n)]);
    setNameInput("");
  };

  const resetChat = () => {
    abortRef.current?.abort();
    setMessages([welcomeFor(name)]);
    setBusy(false);
    stickRef.current = true;
  };

  const changeName = () => {
    abortRef.current?.abort();
    localStorage.removeItem(NAME_KEY);
    setName("");
    setMessages([]);
    setBusy(false);
  };

  // append buffered stream text to its message at most once per frame (smooth + cheap)
  const flushBuffer = useCallback(() => {
    rafRef.current = 0;
    const { id, text } = bufferRef.current;
    if (!id || !text) return;
    bufferRef.current = { id, text: "" };
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, content: m.content + text, pending: false } : m)));
  }, []);

  const send = async (override, base = messages) => {
    const text = String(override ?? input).trim().slice(0, MAX_INPUT);
    if (!text || busy || !name) return;

    const history = base
      .filter((m) => !m.scripted && !m.error && m.content)
      .slice(-HISTORY_SENT)
      .map((m) => ({ role: m.role === "bot" ? "assistant" : "user", content: m.content.slice(0, 700) }));

    const botId = uid();
    setMessages([...base, { id: uid(), role: "user", content: text }, { id: botId, role: "bot", content: "", pending: true }]);
    setInput("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    stickRef.current = true;
    setBusy(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    bufferRef.current = { id: botId, text: "" };
    let received = false;
    try {
      await streamBotChat({
        name,
        message: text,
        history,
        signal: ctrl.signal,
        onDelta: (chunk) => {
          received = true;
          bufferRef.current.text += chunk;
          if (!rafRef.current) rafRef.current = requestAnimationFrame(flushBuffer);
        },
      });
      cancelAnimationFrame(rafRef.current);
      flushBuffer();
      if (!received) {
        setMessages((ms) => ms.map((m) => (m.id === botId ? { ...m, pending: false, error: true, content: "I didn't get a reply that time. Please try again." } : m)));
      }
    } catch (err) {
      cancelAnimationFrame(rafRef.current);
      flushBuffer();
      if (err?.name === "AbortError") {
        setMessages((ms) => ms.flatMap((m) => (m.id !== botId ? [m] : m.content ? [{ ...m, pending: false }] : [])));
      } else {
        // TypeError = the request never reached the server (offline, blocked, server down)
        const msg = err instanceof TypeError || !err?.message
          ? "I couldn't reach the server. Check your connection and try again."
          : err.message;
        setMessages((ms) => ms.map((m) => (m.id === botId ? { ...m, pending: false, error: true, content: (m.content ? m.content + "\n\n" : "") + msg } : m)));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const stop = () => abortRef.current?.abort();

  const retryLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser || busy) return;
    const idx = messages.findIndex((m) => m.id === lastUser.id);
    send(lastUser.content, messages.slice(0, idx)); // the failed turn is replaced by the new one
  };

  const onInputChange = (e) => {
    setInput(e.target.value.slice(0, MAX_INPUT));
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };

  const onInputKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const onlyWelcome = messages.length === 1 && messages[0].scripted;
  const lastMsg = messages[messages.length - 1];
  const canRetry = !busy && lastMsg?.error;

  const ui = (
    <div className="bb-root" data-open={open ? "true" : "false"}>
      {/* ── Panel ── */}
      <section
        id="bb-panel"
        className={`bb-panel${open ? " open" : ""}`}
        role="dialog"
        aria-label="Buggy Bot chat"
        aria-hidden={!open}
      >
        <header className="bb-head">
          <div className="bb-avatar"><BuggyIcon size={26} /></div>
          <div className="bb-head-text">
            <strong>Buggy Bot</strong>
            <span><i className="bb-dot" aria-hidden="true" /> Ask me about Bug Detector</span>
          </div>
          {name && (
            <button type="button" className="bb-icon-btn" onClick={resetChat} title="Start a new chat" aria-label="Start a new chat">
              <FaRedoAlt aria-hidden="true" />
            </button>
          )}
          <button type="button" className="bb-icon-btn" onClick={() => setOpen(false)} title="Close chat" aria-label="Close chat">
            <FaTimes aria-hidden="true" />
          </button>
        </header>

        {!name ? (
          /* Step 1 — ask who we're talking to */
          <div className="bb-body bb-name-step">
            <div className="bb-hero"><BuggyIcon size={56} /></div>
            <div className="bb-bubble bot">
              <p>Hi there! I'm <strong>Buggy Bot</strong>, your Bug Detector helper.</p>
              <p>Before we start, what's your name?</p>
            </div>
            <form className="bb-name-form" onSubmit={submitName}>
              <label htmlFor="bb-name" className="bb-sr">Your name</label>
              <input
                id="bb-name"
                ref={nameRef}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value.slice(0, MAX_NAME))}
                placeholder="Type your name"
                autoComplete="given-name"
                maxLength={MAX_NAME}
                enterKeyHint="go"
              />
              <button type="submit" className="bb-primary" disabled={!cleanName(nameInput)}>
                Start chatting
              </button>
            </form>
            <p className="bb-fineprint">No account needed. I only use your name to say hello.</p>
          </div>
        ) : (
          <>
            <div
              className="bb-body bb-log"
              ref={listRef}
              onScroll={onScroll}
              role="log"
              aria-live="polite"
              aria-busy={busy}
              aria-label="Conversation"
            >
              {messages.map((m) => (
                <div key={m.id} className={`bb-row ${m.role}`}>
                  {m.role === "bot" && <div className="bb-mini-avatar"><BuggyIcon size={18} /></div>}
                  <div className={`bb-bubble ${m.role}${m.error ? " error" : ""}`}>
                    {m.pending && !m.content ? (
                      <span className="bb-typing" role="status" aria-label="Buggy Bot is typing"><i /><i /><i /></span>
                    ) : m.role === "bot" ? (
                      <Rich text={m.content} />
                    ) : (
                      <p>{m.content}</p>
                    )}
                  </div>
                </div>
              ))}

              {onlyWelcome && !busy && (
                <div className="bb-chips" aria-label="Suggested questions">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" className="bb-chip" onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              )}

              {canRetry && (
                <button type="button" className="bb-retry" onClick={retryLast}>
                  <FaRedoAlt aria-hidden="true" /> Try again
                </button>
              )}
            </div>

            {!atBottom && (
              <button type="button" className="bb-jump" onClick={scrollToEnd} aria-label="Jump to latest message">
                <FaChevronDown aria-hidden="true" />
              </button>
            )}

            <form className="bb-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <label htmlFor="bb-input" className="bb-sr">Message Buggy Bot</label>
              <textarea
                id="bb-input"
                ref={inputRef}
                rows={1}
                value={input}
                onChange={onInputChange}
                onKeyDown={onInputKey}
                placeholder="Type your question…"
                maxLength={MAX_INPUT}
                enterKeyHint="send"
              />
              {busy ? (
                <button type="button" className="bb-send stop" onClick={stop} aria-label="Stop reply" title="Stop">
                  <FaStop aria-hidden="true" />
                </button>
              ) : (
                <button type="submit" className="bb-send" disabled={!input.trim()} aria-label="Send message" title="Send">
                  <FaPaperPlane aria-hidden="true" />
                </button>
              )}
            </form>
            <div className="bb-foot">
              Chatting as <strong>{name}</strong> ·{" "}
              <button type="button" onClick={changeName}>Not you?</button>
            </div>
          </>
        )}
      </section>

      {/* ── Launcher ── */}
      {showTeaser && !open && (
        <div className="bb-teaser" role="note">
          <button type="button" className="bb-teaser-text" onClick={openChat}>
            Hi! Need help with Bug Detector?
          </button>
          <button
            type="button"
            className="bb-teaser-x"
            aria-label="Dismiss"
            onClick={() => { setShowTeaser(false); sessionStorage.setItem(TEASER_KEY, "1"); }}
          >
            <FaTimes aria-hidden="true" />
          </button>
        </div>
      )}
      <button
        ref={launcherRef}
        type="button"
        className="bb-launcher"
        onClick={() => (open ? setOpen(false) : openChat())}
        aria-label={open ? "Close Buggy Bot chat" : "Open Buggy Bot chat"}
        aria-expanded={open}
        aria-controls="bb-panel"
      >
        <span className="bb-launcher-ring" aria-hidden="true" />
        {open ? <FaTimes aria-hidden="true" className="bb-launcher-x" /> : <BuggyIcon size={34} />}
      </button>
    </div>
  );

  return createPortal(ui, document.body);
}
