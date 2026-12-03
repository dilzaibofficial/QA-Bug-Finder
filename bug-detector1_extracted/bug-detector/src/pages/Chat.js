import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import Avatar from "./Avatar";
import VerifiedBadge from "./VerifiedBadge";
import AdminBadge from "./AdminBadge";
import { socket } from "../socket";
import "./chat.css";
import {
  FaHashtag, FaUsers, FaLifeRing, FaPaperclip, FaSmile, FaPaperPlane,
  FaTimes, FaReply, FaFileAlt, FaDownload, FaArrowLeft,
} from "react-icons/fa";

const BASE = process.env.REACT_APP_API_BASE || "http://localhost:5000";
const EMOJIS = ["😀", "😂", "❤️", "👍", "👎", "😮", "😢", "🎉", "🔥", "🙏"];
const REACTION_SET = ["👍", "❤️", "😂", "😮", "😢", "🎉"];

function timeOf(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString();
}

function channelIcon(type) {
  if (type === "public") return <FaHashtag />;
  if (type === "team") return <FaUsers />;
  return <FaLifeRing />;
}

function Chat() {
  const location = useLocation();
  const userId = localStorage.getItem("user_id") || "";
  const userName = localStorage.getItem("user_name") || "You";

  const [channels, setChannels] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [text, setText] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [reactingTo, setReactingTo] = useState(null);
  const [typingUsers, setTypingUsers] = useState({}); // userId -> name
  const [uploading, setUploading] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false); // WhatsApp-style: list <-> conversation on phone

  const fileInputRef = useRef(null);
  const bottomRef = useRef(null);
  const activeIdRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  activeIdRef.current = activeId;

  const loadChannels = () => {
    fetch(`${BASE}/api/chat/channels?user_id=${userId}`)
      .then((r) => r.json())
      .then((res) => {
        const list = res.channels || [];
        setChannels(list);
        if (!activeIdRef.current && list.length > 0) {
          const wantSupport = location.state?.openChannel === "support";
          const initial = wantSupport ? list.find((c) => c.type === "support") : list[0];
          setActiveId((initial || list[0]).id);
          if (wantSupport) setMobileChatOpen(true); // deep link from Help & Support jumps straight in
        }
        socket.emit("join", { channel_ids: list.map((c) => c.id) });
      });
  };

  useEffect(() => {
    loadChannels();
    const poll = setInterval(loadChannels, 8000); // catches channels for newly-joined projects
    return () => clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeId) return;
    setLoadingMsgs(true);
    fetch(`${BASE}/api/chat/messages?channel_id=${activeId}&user_id=${userId}&limit=50`)
      .then((r) => r.json())
      .then((res) => setMessages(res.messages || []))
      .finally(() => setLoadingMsgs(false));
    setTypingUsers({});
    setChannels((prev) => prev.map((c) => (c.id === activeId ? { ...c, unread: 0 } : c)));
    socket.emit("mark_read", { user_id: userId, channel_id: activeId });
  }, [activeId, userId]);

  useEffect(() => {
    const onNewMessage = (msg) => {
      if (msg.channel_id === activeIdRef.current) {
        setMessages((prev) => [...prev, msg]);
        socket.emit("mark_read", { user_id: userId, channel_id: msg.channel_id });
      } else if (msg.sender_id !== userId) {
        setChannels((prev) =>
          prev.map((c) => (c.id === msg.channel_id ? { ...c, unread: (c.unread || 0) + 1 } : c))
        );
      }
    };

    const onTyping = (data) => {
      if (data.channel_id !== activeIdRef.current || data.user_id === userId) return;
      setTypingUsers((prev) => ({ ...prev, [data.user_id]: data.user_name }));
    };

    const onStopTyping = (data) => {
      setTypingUsers((prev) => {
        const next = { ...prev };
        delete next[data.user_id];
        return next;
      });
    };

    const onReacted = ({ message_id, reactions }) => {
      setMessages((prev) => prev.map((m) => (m._id === message_id ? { ...m, reactions } : m)));
    };

    socket.on("new_message", onNewMessage);
    socket.on("user_typing", onTyping);
    socket.on("user_stopped_typing", onStopTyping);
    socket.on("message_reacted", onReacted);

    return () => {
      socket.off("new_message", onNewMessage);
      socket.off("user_typing", onTyping);
      socket.off("user_stopped_typing", onStopTyping);
      socket.off("message_reacted", onReacted);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typingUsers]);

  const activeChannel = channels.find((c) => c.id === activeId);

  const grouped = useMemo(() => {
    const groups = [];
    let lastDay = null;
    messages.forEach((m) => {
      const day = dayLabel(m.created_at);
      if (day !== lastDay) {
        groups.push({ day, items: [] });
        lastDay = day;
      }
      groups[groups.length - 1].items.push(m);
    });
    return groups;
  }, [messages]);

  const emitTyping = () => {
    socket.emit("typing", { channel_id: activeId, user_id: userId, user_name: userName });
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit("stop_typing", { channel_id: activeId, user_id: userId });
    }, 1800);
  };

  const sendMessage = (extra = {}) => {
    const trimmed = text.trim();
    if (!trimmed && !extra.attachment_url) return;

    socket.emit("send_message", {
      channel_id: activeId,
      sender_id: userId,
      sender_name: userName,
      type: extra.type || "text",
      content: trimmed,
      attachment_url: extra.attachment_url || "",
      attachment_name: extra.attachment_name || "",
      reply_to: replyingTo?._id || null,
    });

    setText("");
    setReplyingTo(null);
    setShowEmoji(false);
    clearTimeout(typingTimeoutRef.current);
    socket.emit("stop_typing", { channel_id: activeId, user_id: userId });
  };

  const handleFilePick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    form.append("user_id", userId);
    try {
      const res = await fetch(`${BASE}/api/chat/upload`, { method: "POST", body: form }).then((r) => r.json());
      if (res.error) return;
      sendMessage({ type: res.kind, attachment_url: `${BASE}${res.url}`, attachment_name: res.name });
    } finally {
      setUploading(false);
    }
  };

  const toggleReaction = (messageId, emoji) => {
    socket.emit("react_message", { message_id: messageId, channel_id: activeId, user_id: userId, emoji });
    setReactingTo(null);
  };

  return (
    <Sidebar>
      <div className={`chat-page ${mobileChatOpen ? "mobile-chat-open" : ""}`}>
        <div className="chat-channel-list">
          <div className="chat-channel-heading">Channels</div>
          {channels.filter((c) => c.type !== "support").map((c) => (
            <button
              key={c.id}
              className={`chat-channel-item ${activeId === c.id ? "active" : ""}`}
              onClick={() => { setActiveId(c.id); setMobileChatOpen(true); }}
            >
              <span className="chat-channel-icon">{channelIcon(c.type)}</span>
              <span className="chat-channel-name">{c.name}</span>
              {c.unread > 0 && <span className="chat-unread-pill">{c.unread}</span>}
            </button>
          ))}

          <div className="chat-channel-heading">Support</div>
          {channels.filter((c) => c.type === "support").map((c) => (
            <button
              key={c.id}
              className={`chat-channel-item ${activeId === c.id ? "active" : ""}`}
              onClick={() => { setActiveId(c.id); setMobileChatOpen(true); }}
            >
              <span className="chat-channel-icon">{channelIcon(c.type)}</span>
              <span className="chat-channel-name">{c.name}</span>
              {c.unread > 0 && <span className="chat-unread-pill">{c.unread}</span>}
            </button>
          ))}
        </div>

        <div className="chat-main">
          {activeChannel ? (
            <>
              <div className="chat-header">
                <button className="chat-back-btn" onClick={() => setMobileChatOpen(false)} aria-label="Back to chats">
                  <FaArrowLeft />
                </button>
                <span className="chat-channel-icon">{channelIcon(activeChannel.type)}</span>
                <div>
                  <h3>{activeChannel.name}</h3>
                  <span className="chat-header-sub">
                    {activeChannel.type === "public"
                      ? "Everyone can post here"
                      : activeChannel.type === "support"
                      ? "Chat with the Bug Detector team"
                      : "Project group chat"}
                  </span>
                </div>
              </div>

              <div className="chat-messages">
                {loadingMsgs && <p className="chat-loading">Loading…</p>}

                {grouped.map((group) => (
                  <React.Fragment key={group.day}>
                    <div className="chat-day-divider"><span>{group.day}</span></div>
                    {group.items.map((m) => {
                      const mine = m.sender_id === userId;
                      return (
                        <div className={`chat-msg-row ${mine ? "mine" : ""}`} key={m._id}>
                          {!mine && (
                            <Avatar name={m.sender_name} avatarUrl={m.sender_avatar} size={30} />
                          )}
                          <div className="chat-msg-bubble">
                            {!mine && (
                              <div className="chat-msg-sender">
                                {m.sender_name}
                                {m.sender_is_admin ? (
                                  <AdminBadge size={11} />
                                ) : (
                                  m.sender_verified && <VerifiedBadge size={11} />
                                )}
                              </div>
                            )}

                            {m.reply_preview && (
                              <div className="chat-reply-quote">
                                <strong>{m.reply_preview.sender_name}</strong>
                                <span>{m.reply_preview.content}</span>
                              </div>
                            )}

                            {m.type === "text" && <p className="chat-msg-text">{m.content}</p>}

                            {(m.type === "image" || m.type === "gif") && (
                              <img className="chat-msg-image" src={m.attachment_url} alt={m.attachment_name} />
                            )}

                            {m.type === "file" && (
                              <a className="chat-msg-file" href={m.attachment_url} target="_blank" rel="noreferrer" download>
                                <FaFileAlt />
                                <span>{m.attachment_name}</span>
                                <FaDownload />
                              </a>
                            )}

                            {m.content && m.type !== "text" && <p className="chat-msg-caption">{m.content}</p>}

                            <div className="chat-msg-meta">
                              <span>{timeOf(m.created_at)}</span>
                            </div>

                            <div className="chat-msg-hover-actions">
                              <button onClick={() => setReplyingTo(m)} title="Reply"><FaReply /></button>
                              <button onClick={() => setReactingTo(reactingTo === m._id ? null : m._id)} title="React">
                                <FaSmile />
                              </button>
                            </div>

                            {reactingTo === m._id && (
                              <div className="chat-reaction-picker">
                                {REACTION_SET.map((e) => (
                                  <button key={e} onClick={() => toggleReaction(m._id, e)}>{e}</button>
                                ))}
                              </div>
                            )}

                            {Object.keys(m.reactions || {}).length > 0 && (
                              <div className="chat-reactions-row">
                                {Object.entries(m.reactions).map(([emoji, users]) => (
                                  <button
                                    key={emoji}
                                    className={`chat-reaction-pill ${users.includes(userId) ? "mine" : ""}`}
                                    onClick={() => toggleReaction(m._id, emoji)}
                                  >
                                    {emoji} {users.length}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}

                {Object.keys(typingUsers).length > 0 && (
                  <div className="chat-typing-indicator">
                    <span className="chat-typing-dots"><i></i><i></i><i></i></span>
                    {Object.values(typingUsers).join(", ")} {Object.keys(typingUsers).length > 1 ? "are" : "is"} typing…
                  </div>
                )}

                <div ref={bottomRef} />
              </div>

              {replyingTo && (
                <div className="chat-replying-strip">
                  <div>
                    <strong>Replying to {replyingTo.sender_name}</strong>
                    <span>{replyingTo.content || replyingTo.attachment_name}</span>
                  </div>
                  <button onClick={() => setReplyingTo(null)}><FaTimes /></button>
                </div>
              )}

              <div className="chat-composer">
                <input type="file" ref={fileInputRef} hidden onChange={handleFilePick} />
                <button
                  className="chat-composer-icon"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  title="Attach image, gif or file"
                >
                  <FaPaperclip />
                </button>

                <div className="chat-emoji-wrap">
                  <button className="chat-composer-icon" onClick={() => setShowEmoji((v) => !v)} title="Emoji">
                    <FaSmile />
                  </button>
                  {showEmoji && (
                    <div className="chat-emoji-panel">
                      {EMOJIS.map((e) => (
                        <button key={e} onClick={() => setText((t) => t + e)}>{e}</button>
                      ))}
                    </div>
                  )}
                </div>

                <input
                  type="text"
                  placeholder={uploading ? "Uploading…" : `Message ${activeChannel.name}`}
                  value={text}
                  disabled={uploading}
                  onChange={(e) => {
                    setText(e.target.value);
                    emitTyping();
                  }}
                  onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                />

                <button className="chat-send-btn" onClick={() => sendMessage()} disabled={uploading}>
                  <FaPaperPlane />
                </button>
              </div>
            </>
          ) : (
            <div className="chat-empty-state">Loading channels…</div>
          )}
        </div>
      </div>
    </Sidebar>
  );
}

export default Chat;
