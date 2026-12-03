import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import Avatar from "./Avatar";
import VerifiedBadge from "./VerifiedBadge";
import "./notes.css";
import {
  FiSearch, FiPlus, FiFileText, FiMessageSquare, FiStar, FiMoreVertical,
  FiTrash2, FiX, FiCheck, FiCalendar, FiUser, FiPaperclip, FiTag, FiCornerDownRight,
} from "react-icons/fi";
import { FaThumbtack } from "react-icons/fa";
import { getNotes, createNote, replyToNote, togglePinNote, deleteNote } from "../api";

const POLL_MS = 5000;

function timeAgo(iso) {
  if (!iso) return "";
  const diffMs = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diffMs / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

function Notes() {
  const userId = localStorage.getItem("user_id") || "";
  const location = useLocation();

  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("all");
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(null);

  const [showNewNote, setShowNewNote] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [replyOpenFor, setReplyOpenFor] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  const [form, setForm] = useState({
    title: "", type: "note", file: "", path: "", bug: "", content: "",
  });
  const [saving, setSaving] = useState(false);

  const pollRef = useRef(null);

  const load = (silent = false) => {
    if (!silent) setLoading(true);
    getNotes(userId)
      .then((res) => {
        if (!res.error) setNotes(res.notes || []);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    pollRef.current = setInterval(() => load(true), POLL_MS);
    return () => clearInterval(pollRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Arrived here from History's "Add note for this file" action.
  useEffect(() => {
    const prefillFile = location.state?.prefillFile;
    if (prefillFile) {
      setForm((p) => ({ ...p, file: prefillFile }));
      setShowNewNote(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  const topLevel = useMemo(() => notes.filter((n) => !n.parent_id), [notes]);
  const repliesOf = (id) =>
    notes.filter((n) => n.parent_id === id).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  const totalNotes = topLevel.length;
  const pinnedCount = topLevel.filter((n) => n.pinned).length;
  const commentsCount = topLevel.filter((n) => n.type === "comment").length;

  const files = [...new Set(topLevel.map((n) => n.file).filter(Boolean))];

  const filtered = useMemo(() => {
    let result = [...topLevel];
    if (view === "notes") result = result.filter((n) => n.type === "note");
    if (view === "comments") result = result.filter((n) => n.type === "comment");
    if (view === "pinned") result = result.filter((n) => n.pinned);

    const q = search.trim().toLowerCase();
    if (q) {
      result = result.filter((n) =>
        [n.title, n.content, n.file, n.path, n.bug, n.author_name]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q)
      );
    }

    result.sort((a, b) => (b.pinned - a.pinned) || new Date(b.created_at) - new Date(a.created_at));
    return result;
  }, [topLevel, view, search]);

  const resetForm = () => setForm({ title: "", type: "note", file: "", path: "", bug: "", content: "" });

  const saveNewNote = async () => {
    if (!form.title.trim() || !form.content.trim()) return;
    setSaving(true);
    const res = await createNote(userId, {
      title: form.title.trim(),
      type: form.type,
      file: form.file.trim(),
      path: form.path.trim(),
      bug: form.bug.trim(),
      content: form.content.trim(),
    });
    setSaving(false);
    if (res.error) return;
    setShowNewNote(false);
    resetForm();
    load(true);
  };

  const handlePin = (id) => {
    togglePinNote(id).then((res) => {
      if (res.error) return;
      setNotes((prev) => prev.map((n) => (n._id === id ? { ...n, pinned: res.pinned } : n)));
    });
    setMenuOpen(null);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    deleteNote(deleteTarget._id).then((res) => {
      if (res.error) return;
      setNotes((prev) => prev.filter((n) => n._id !== deleteTarget._id && n.parent_id !== deleteTarget._id));
      setDeleteTarget(null);
    });
  };

  const sendReply = async (noteId) => {
    if (!replyText.trim()) return;
    setSendingReply(true);
    const res = await replyToNote(noteId, userId, replyText.trim());
    setSendingReply(false);
    if (res.error) return;
    setReplyText("");
    setReplyOpenFor(null);
    load(true);
  };

  const getTypeLabel = (type) => (type === "comment" ? "Comment" : "Note");

  return (
    <Sidebar>
      <div className="notes-page" onClick={() => menuOpen && setMenuOpen(null)}>
        <div className="notes-header">
          <div className="notes-header-left">
            <div className="notes-title-icon">
              <FiMessageSquare />
            </div>
            <div>
              <h1>Notes &amp; Comments</h1>
              <p>Save important observations, bug discussions, solutions and meeting notes.</p>
            </div>
          </div>

          <button className="notes-new-button" onClick={() => setShowNewNote(true)}>
            <FiPlus /> New Note
          </button>
        </div>

        <div className="notes-summary">
          <button
            type="button"
            className={`notes-summary-card notes-summary-purple ${view === "all" ? "notes-summary-active" : ""}`}
            onClick={() => setView("all")}
          >
            <div className="notes-summary-icon"><FiFileText /></div>
            <div className="notes-summary-content">
              <span>Total Notes</span>
              <strong>{totalNotes}</strong>
            </div>
          </button>

          <button
            type="button"
            className={`notes-summary-card notes-summary-yellow ${view === "pinned" ? "notes-summary-active" : ""}`}
            onClick={() => setView("pinned")}
          >
            <div className="notes-summary-icon"><FaThumbtack /></div>
            <div className="notes-summary-content">
              <span>Pinned</span>
              <strong>{pinnedCount}</strong>
            </div>
          </button>

          <button
            type="button"
            className={`notes-summary-card notes-summary-green ${view === "comments" ? "notes-summary-active" : ""}`}
            onClick={() => setView("comments")}
          >
            <div className="notes-summary-icon"><FiMessageSquare /></div>
            <div className="notes-summary-content">
              <span>Comments</span>
              <strong>{commentsCount}</strong>
            </div>
          </button>
        </div>

        <div className="notes-filter-bar">
          <div className="notes-search-box">
            <FiSearch />
            <input
              type="text"
              placeholder="Search notes, files, bugs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="notes-filter-tabs">
            <button className={view === "all" ? "notes-filter-active" : ""} onClick={() => setView("all")}>All</button>
            <button className={view === "notes" ? "notes-filter-active" : ""} onClick={() => setView("notes")}>Notes</button>
            <button className={view === "comments" ? "notes-filter-active" : ""} onClick={() => setView("comments")}>Comments</button>
            <button className={view === "pinned" ? "notes-filter-active" : ""} onClick={() => setView("pinned")}>Pinned</button>
          </div>
        </div>

        <div className="notes-list-card">
          <div className="notes-list-heading">
            <div>
              <FiStar />
              {view === "pinned" ? "Pinned Notes" : view === "comments" ? "Comments" : view === "notes" ? "All Notes" : "All Notes & Comments"}
            </div>
            <span>{filtered.length} items</span>
          </div>

          {loading && <p style={{ padding: 24, color: "#94a3b8" }}>Loading…</p>}

          {!loading && filtered.length > 0 ? (
            <div className="notes-list">
              {filtered.map((note) => {
                const replies = repliesOf(note._id);
                return (
                  <div className="notes-thread" key={note._id}>
                    <div className="notes-item" onClick={(e) => e.stopPropagation()}>
                      <div className={`notes-item-icon ${note.type === "comment" ? "notes-comment-icon" : "notes-note-icon"}`}>
                        {note.type === "comment" ? <FiMessageSquare /> : <FiFileText />}
                      </div>

                      <div className="notes-item-main">
                        <div className="notes-item-title-row">
                          <div>
                            <h3>{note.title}</h3>
                            <span className="notes-type-small">{getTypeLabel(note.type)}</span>
                          </div>
                          {note.pinned && (
                            <span className="notes-pinned-badge"><FaThumbtack /> Pinned</span>
                          )}
                        </div>

                        {(note.file || note.path) && (
                          <div className="notes-file-line">
                            <FiPaperclip />
                            <span>{note.file || "No file attached"}</span>
                            {note.path && (<><b>/</b><span>{note.path}</span></>)}
                          </div>
                        )}

                        <p className="notes-item-excerpt">{note.content}</p>

                        <div className="notes-item-meta">
                          {note.bug && (<span className="notes-bug-tag"><FiTag />{note.bug}</span>)}
                          <span><FiUser />{note.author_name}{note.author_verified && <VerifiedBadge size={11} />}</span>
                          <span><FiCalendar />{timeAgo(note.created_at)}</span>
                          <button
                            type="button"
                            className="notes-reply-trigger"
                            onClick={() => setReplyOpenFor(replyOpenFor === note._id ? null : note._id)}
                          >
                            <FiCornerDownRight /> Reply
                          </button>
                        </div>
                      </div>

                      <div className="notes-item-right">
                        <span className={`notes-type-badge ${note.type === "comment" ? "notes-comment-badge" : "notes-note-badge"}`}>
                          {note.type === "comment" ? <FiMessageSquare /> : <FiFileText />}
                          {getTypeLabel(note.type)}
                        </span>

                        <button
                          type="button"
                          className="notes-menu-button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen(menuOpen === note._id ? null : note._id);
                          }}
                        >
                          <FiMoreVertical />
                        </button>

                        {menuOpen === note._id && (
                          <div className="notes-context-menu" onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => handlePin(note._id)}>
                              <FiStar /> {note.pinned ? "Unpin" : "Pin"}
                            </button>
                            <button
                              className="notes-delete-option"
                              onClick={() => { setDeleteTarget(note); setMenuOpen(null); }}
                            >
                              <FiTrash2 /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {replies.length > 0 && (
                      <div className="notes-replies">
                        {replies.map((r) => (
                          <div className="notes-reply-item" key={r._id}>
                            <Avatar name={r.author_name} avatarUrl={r.author_avatar} size={28} fontSize={11.5} />
                            <div className="notes-reply-body">
                              <div className="notes-reply-head">
                                <strong>{r.author_name}{r.author_verified && <VerifiedBadge size={11} />}</strong>
                                <span>{timeAgo(r.created_at)}</span>
                              </div>
                              <p>{r.content}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {replyOpenFor === note._id && (
                      <div className="notes-reply-composer" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          autoFocus
                          placeholder="Write a reply…"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && sendReply(note._id)}
                        />
                        <button disabled={sendingReply || !replyText.trim()} onClick={() => sendReply(note._id)}>
                          {sendingReply ? "…" : "Send"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            !loading && (
              <div className="notes-empty">
                <div className="notes-empty-icon"><FiFileText /></div>
                <h3>No notes found</h3>
                <p>Try changing your filters or create a new note.</p>
                <button onClick={() => setShowNewNote(true)}><FiPlus /> New Note</button>
              </div>
            )
          )}
        </div>

        {showNewNote && (
          <div className="notes-modal-overlay" onClick={() => { setShowNewNote(false); resetForm(); }}>
            <div className="notes-form-modal" onClick={(e) => e.stopPropagation()}>
              <div className="notes-modal-header">
                <div>
                  <h2>Create New Note</h2>
                  <p>Add an observation, comment or bug-related note.</p>
                </div>
                <button onClick={() => { setShowNewNote(false); resetForm(); }}><FiX /></button>
              </div>

              <div className="notes-form">
                <label>Title <span>*</span></label>
                <input
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Enter note title..."
                />

                <label>Type</label>
                <div className="notes-type-choice">
                  <button
                    className={form.type === "note" ? "notes-choice-active" : ""}
                    onClick={() => setForm((p) => ({ ...p, type: "note" }))}
                  >
                    <FiFileText /> Note
                  </button>
                  <button
                    className={form.type === "comment" ? "notes-choice-active" : ""}
                    onClick={() => setForm((p) => ({ ...p, type: "comment" }))}
                  >
                    <FiMessageSquare /> Comment
                  </button>
                </div>

                <label>Related File</label>
                <input
                  value={form.file}
                  onChange={(e) => setForm((p) => ({ ...p, file: e.target.value }))}
                  placeholder="Select file (optional)"
                  list="notes-file-list"
                />
                <datalist id="notes-file-list">
                  {files.map((f) => (<option key={f} value={f} />))}
                </datalist>

                <label>Related Bug</label>
                <input
                  value={form.bug}
                  onChange={(e) => setForm((p) => ({ ...p, bug: e.target.value }))}
                  placeholder="e.g. BUG-003 (optional)"
                />

                <label>Description <span>*</span></label>
                <textarea
                  value={form.content}
                  onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                  placeholder="Write your note or comment here..."
                  rows="5"
                />
              </div>

              <div className="notes-modal-footer">
                <button className="notes-cancel-button" onClick={() => { setShowNewNote(false); resetForm(); }}>
                  Cancel
                </button>
                <button
                  className="notes-save-button"
                  disabled={saving || !form.title.trim() || !form.content.trim()}
                  onClick={saveNewNote}
                >
                  <FiCheck /> {saving ? "Saving…" : "Save Note"}
                </button>
              </div>
            </div>
          </div>
        )}

        {deleteTarget && (
          <div className="notes-modal-overlay" onClick={() => setDeleteTarget(null)}>
            <div className="notes-delete-modal" onClick={(e) => e.stopPropagation()}>
              <button className="notes-delete-close" onClick={() => setDeleteTarget(null)}><FiX /></button>
              <div className="notes-delete-icon"><FiTrash2 /></div>
              <h2>Delete this note?</h2>
              <p>
                Are you sure you want to delete <strong>{deleteTarget.title}</strong>?
                {repliesOf(deleteTarget._id).length > 0 && " Its replies will be deleted too."}
                <br />This action cannot be undone.
              </p>
              <div className="notes-delete-actions">
                <button onClick={() => setDeleteTarget(null)}>Cancel</button>
                <button className="notes-confirm-delete" onClick={confirmDelete}>
                  <FiTrash2 /> Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Sidebar>
  );
}

export default Notes;
