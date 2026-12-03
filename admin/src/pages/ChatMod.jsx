import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiHash, FiUsers, FiLifeBuoy, FiTrash2, FiMessageSquare, FiSend, FiCheckCircle,
} from "react-icons/fi";
import {
  getChannels, getMessages, deleteMessage, deleteChannel, getAvatarFullUrl,
  getAdminId, getAdminName, getAdminAvatar,
} from "../api";
import { socket } from "../socket";
import ConfirmDialog from "../components/ConfirmDialog";
import "../components/Pages.css";
import "./ChatMod.css";

const ICONS = { public: <FiHash />, team: <FiUsers />, support: <FiLifeBuoy /> };

function ChatMod() {
  const location = useLocation();
  const [channels, setChannels] = useState([]);
  const [activeId, setActiveId] = useState(location.state?.channelId || null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState(null);
  const [deleteChan, setDeleteChan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState("");
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const scrollRef = useRef(null);
  const adminId = getAdminId();

  const loadChannels = () =>
    getChannels().then((res) => {
      if (res.error) return;
      const list = res.channels || [];
      setChannels(list);
      socket.emit("join", { channel_ids: list.map((c) => c.id) });
    });

  useEffect(() => {
    loadChannels();
  }, []);

  // Live: new messages anywhere land here in real time — appended if that
  // channel is open, and always bump its unread count in the list so a
  // fresh Help & Support message is visible without needing to click in.
  useEffect(() => {
    const onNewMessage = (msg) => {
      if (msg.channel_id === activeIdRef.current) {
        setMessages((prev) => [...prev, msg]);
      }
      setChannels((prev) =>
        prev.map((c) => (c.id === msg.channel_id ? { ...c, message_count: c.message_count + 1 } : c))
      );
    };
    socket.on("new_message", onNewMessage);
    return () => socket.off("new_message", onNewMessage);
  }, []);

  useEffect(() => {
    if (!activeId) return;
    setLoadingMsgs(true);
    getMessages(activeId).then((res) => !res.error && setMessages(res.messages || [])).finally(() => setLoadingMsgs(false));
  }, [activeId]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2500); };

  const handleSend = (e) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !activeId) return;
    socket.emit("send_message", {
      channel_id: activeId,
      sender_id: adminId,
      sender_name: getAdminName(),
      type: "text",
      content: trimmed,
    });
    setDraft("");
  };

  const handleDeleteMsg = async () => {
    setBusy(true);
    const res = await deleteMessage(deleteMsg._id);
    setBusy(false);
    if (res.error) { flash(res.error); return; }
    setMessages((prev) => prev.filter((m) => m._id !== deleteMsg._id));
    setDeleteMsg(null);
    flash("Message deleted");
  };

  const handleDeleteChan = async () => {
    setBusy(true);
    const res = await deleteChannel(deleteChan.id);
    setBusy(false);
    if (res.error) { flash(res.error); return; }
    setDeleteChan(null);
    if (activeId === deleteChan.id) { setActiveId(null); setMessages([]); }
    flash("Channel deleted");
    loadChannels();
  };

  const active = channels.find((c) => c.id === activeId);

  return (
    <div className="chatmod-layout">
      <div className="glass chatmod-list">
        <h3 className="chatmod-heading">Channels</h3>
        {channels.map((c) => (
          <div key={c.id} className={`chatmod-channel ${activeId === c.id ? "active" : ""}`} onClick={() => setActiveId(c.id)}>
            <span className="chatmod-channel-icon">{ICONS[c.type] || <FiHash />}</span>
            <div className="chatmod-channel-info">
              <div className="chatmod-channel-name">{c.name}</div>
              <div className="cell-sub">{c.message_count} messages</div>
            </div>
            {c.type !== "public" && (
              <button
                className="icon-btn danger"
                onClick={(e) => { e.stopPropagation(); setDeleteChan(c); }}
                title="Delete channel"
              >
                <FiTrash2 />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="glass chatmod-messages">
        {!active ? (
          <div className="page-empty"><FiMessageSquare /><p>Pick a channel to review its messages.</p></div>
        ) : (
          <>
            <h3 className="chatmod-heading">{active.name}</h3>
            <div className="chatmod-messages-scroll" ref={scrollRef}>
              {loadingMsgs ? (
                <p className="page-loading">Loading messages…</p>
              ) : messages.length === 0 ? (
                <div className="page-empty"><FiMessageSquare /><p>No messages in {active.name} yet.</p></div>
              ) : (
                <AnimatePresence>
                  {messages.map((m) => (
                    <motion.div
                      key={m._id}
                      className={`chatmod-msg ${m.sender_id === adminId ? "mine" : ""}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, height: 0 }}
                    >
                      <div className="cell-avatar">
                        {m.sender_avatar ? <img src={getAvatarFullUrl(m.sender_avatar)} alt={m.sender_name} /> : (m.sender_name || "?").slice(0, 1).toUpperCase()}
                      </div>
                      <div className="chatmod-msg-body">
                        <div className="chatmod-msg-head">
                          <strong>{m.sender_name}</strong>
                          {m.sender_is_admin && (
                            <span className="chatmod-admin-tick" title="Bug Detector Admin"><FiCheckCircle /></span>
                          )}
                          <span className="cell-sub">{new Date(m.created_at).toLocaleString()}</span>
                        </div>
                        {m.type === "text" ? (
                          <p className="chatmod-msg-text">{m.content}</p>
                        ) : (
                          <p className="chatmod-msg-text">
                            <span className="badge badge-blue">{m.type}</span> {m.attachment_name || m.content}
                          </p>
                        )}
                      </div>
                      <button className="icon-btn danger" onClick={() => setDeleteMsg(m)} title="Delete message">
                        <FiTrash2 />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              )}
            </div>

            <form className="chatmod-composer" onSubmit={handleSend}>
              <div className="cell-avatar">
                {getAdminAvatar() ? <img src={getAvatarFullUrl(getAdminAvatar())} alt="You" /> : getAdminName().slice(0, 1).toUpperCase()}
              </div>
              <input
                className="input"
                placeholder={`Reply in ${active.name}…`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>
                <FiSend /> Send
              </button>
            </form>
          </>
        )}
      </div>

      <AnimatePresence>
        {deleteMsg && (
          <ConfirmDialog
            title="Delete this message?"
            message="This message will be permanently removed from the channel."
            onConfirm={handleDeleteMsg}
            onCancel={() => setDeleteMsg(null)}
            loading={busy}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteChan && (
          <ConfirmDialog
            title="Delete this channel?"
            message={`"${deleteChan.name}" and all ${deleteChan.message_count} of its messages will be permanently deleted.`}
            onConfirm={handleDeleteChan}
            onCancel={() => setDeleteChan(null)}
            loading={busy}
          />
        )}
      </AnimatePresence>

      {toast && (
        <motion.div className="glass-strong" style={{ position: "fixed", bottom: 24, right: 24, padding: "12px 18px", fontSize: 13.5, zIndex: 2000 }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          {toast}
        </motion.div>
      )}
    </div>
  );
}

export default ChatMod;
