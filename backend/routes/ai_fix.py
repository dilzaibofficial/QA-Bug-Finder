"""
AI Bug Fixer  (Bug Plus feature)

A Bug Plus user picks a file, a zip / folder, or a few files inside an upload
and clicks "AI Bug Fixer". Claude reviews each file, returns small line-range
patches, the server applies them, saves the fixed file and marks the matching
bugs as Fixed. Every change is backed up so it can be undone.

Credit-saving design (the bill is the site owner's, so this matters):
  * Only files the ML model flagged are sent (or the files the user picked
    explicitly) — clean files cost nothing.
  * Claude returns line-range patches, not the whole file: output tokens are
    the expensive ones, and a patch is a few hundred of them.
  * Results are cached by content hash — re-running on unchanged code, or the
    same file uploaded twice, never calls the API again.
  * Hard caps: files per job, file size, and a per-user daily budget.
  * Cheapest current model by default (CLAUDE_FIX_MODEL overrides).
"""
import ast
import difflib
import hashlib
import os
import re
import shutil
import sys
import threading
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

from flask import Blueprint, jsonify, request
from pymongo import ReturnDocument

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import claude_client
import config
from db import get_db, is_team_member, is_user_verified, notify_bugs_changed, push_notification
from routes.upload import _log_activity, _resolve_edit_path

ai_fix_bp = Blueprint("ai_fix", __name__)

PROMPT_VERSION = "v1"          # bump to invalidate cached fixes after a prompt change
STALE_JOB_MINUTES = 10         # a "running" job with no progress this long was killed (restart)
MAX_DIFF_CHARS = 60_000

FIXABLE_EXT = {
    ".py", ".js", ".jsx", ".ts", ".tsx", ".java", ".c", ".cpp", ".h", ".hpp",
    ".cs", ".php", ".rb", ".go", ".kt", ".swift", ".rs",
}
BRACE_EXT = FIXABLE_EXT - {".py", ".rb"}
SKIP_DIRS = {"node_modules", ".git", "__pycache__", "venv", ".venv", "dist", "build",
             "__macosx", ".idea", ".vscode", ".next"}
LANG_NAMES = {
    ".py": "Python", ".js": "JavaScript", ".jsx": "JavaScript (JSX)", ".ts": "TypeScript",
    ".tsx": "TypeScript (TSX)", ".java": "Java", ".c": "C", ".cpp": "C++", ".h": "C/C++ header",
    ".hpp": "C++ header", ".cs": "C#", ".php": "PHP", ".rb": "Ruby", ".go": "Go",
    ".kt": "Kotlin", ".swift": "Swift", ".rs": "Rust",
}
SEVERITY_RANK = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
RESOLVED = ["Fixed", "Close"]     # bug statuses that no longer count as a problem in a file

# Cap simultaneous Claude calls across all running jobs (rate-limit friendliness).
_api_slots = threading.BoundedSemaphore(8)


class FixError(Exception):
    """A fix we refuse to apply; the message is shown to the user."""


# ─────────────────────────────────────────────────────────────────────────────
#  Prompt + output schema
# ─────────────────────────────────────────────────────────────────────────────
FIX_SYSTEM = """You are a meticulous senior engineer fixing real bugs in ONE source file.

A metrics-based ML model flagged this file as likely defective. Its line numbers are rough estimates and it cannot see the code's meaning, so review the WHOLE file yourself.

Fix only genuine defects: crashes, null/None/undefined and index errors, wrong conditions or off-by-one logic, unhandled edge cases, swallowed or missing error handling, resource leaks, race conditions, security flaws (injection, hardcoded secrets, unsafe eval), and syntax errors.
Do NOT refactor, rename, reformat, reorder, add comments, or change public behaviour or signatures. Make the smallest edit that fixes each defect. If the file has no real bug, return an empty "fixes" list.

Reply with JSON only:
- "summary": at most 30 words on what was wrong and fixed.
- "fixes": list of edits. Each has "start_line" and "end_line" (inclusive, 1-based line numbers of the ORIGINAL file that you replace), "replacement" (the complete new text for that range, original indentation, NO line-number prefixes; an empty string deletes the range) and "explanation" (at most 20 words).
To insert new code, replace one neighbouring line with itself plus the new lines. Ranges must not overlap and must stay as small as possible."""

FIX_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "fixes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "start_line": {"type": "integer"},
                    "end_line": {"type": "integer"},
                    "replacement": {"type": "string"},
                    "explanation": {"type": "string"},
                },
                "required": ["start_line", "end_line", "replacement", "explanation"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["summary", "fixes"],
    "additionalProperties": False,
}


def _now():
    return datetime.utcnow().isoformat()


def _today():
    return datetime.utcnow().strftime("%Y-%m-%d")


# ─────────────────────────────────────────────────────────────────────────────
#  Pure helpers: line handling, applying patches, syntax sanity checks
# ─────────────────────────────────────────────────────────────────────────────
_LINE_RE = re.compile(r"[^\n]*\n|[^\n]+")
_PREFIX_RE = re.compile(r"^\s*\d+\| ?")
_TOKEN_RE = re.compile(
    r'''//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`''', re.S)


def split_lines(text):
    """Split on \\n only (keeps line endings), so numbering matches editors."""
    return _LINE_RE.findall(text)


def numbered_view(lines):
    width = len(str(len(lines)))
    return "\n".join(f"{i:>{width}}| {l.rstrip(chr(10)).rstrip(chr(13))}" for i, l in enumerate(lines, 1))


def _replacement_lines(replacement, eol, last_has_newline):
    r = (replacement or "").replace("\r\n", "\n")
    if r == "":
        return []
    if r.endswith("\n"):
        r = r[:-1]
    parts = r.split("\n")
    nonempty = [p for p in parts if p.strip()]
    # The model sometimes echoes our "12| " prefixes — strip them if ALL lines have one.
    if nonempty and all(_PREFIX_RE.match(p) for p in nonempty):
        parts = [_PREFIX_RE.sub("", p, count=1) for p in parts]
    lines = [p + eol for p in parts]
    if not last_has_newline:          # replacing the final, newline-less line of the file
        lines[-1] = parts[-1]
    return lines


def apply_fixes(text, fixes):
    """
    Apply line-range patches to `text`.
    Returns (new_text, applied) where applied = [{start_line, end_line, explanation}].
    Raises FixError for anything malformed — we never half-apply a patch.
    """
    src = split_lines(text)
    n = len(src)
    eol = "\r\n" if text.count("\r\n") > text.count("\n") / 2 else "\n"

    cleaned = []
    for f in fixes:
        s, e = f.get("start_line"), f.get("end_line")
        if not isinstance(s, int) or not isinstance(e, int) or isinstance(s, bool) or isinstance(e, bool):
            raise FixError("The AI returned an edit with invalid line numbers.")
        if s < 1 or e < s or e > n:
            raise FixError(f"The AI returned an edit outside the file (lines {s}-{e}, file has {n}).")
        cleaned.append((s, e, f.get("replacement", ""), str(f.get("explanation", ""))[:200]))
    cleaned.sort(key=lambda t: (t[0], t[1]))
    for a, b in zip(cleaned, cleaned[1:]):
        if b[0] <= a[1]:
            raise FixError("The AI returned overlapping edits.")

    out, cursor, applied, removed = [], 1, [], 0
    for s, e, repl, expl in cleaned:
        old = src[s - 1:e]
        new = _replacement_lines(repl, eol, old[-1].endswith("\n"))
        if new == old:                 # a no-op edit — ignore it
            continue
        out.extend(src[cursor - 1:s - 1])
        out.extend(new)
        cursor = e + 1
        removed += e - s + 1
        applied.append({"start_line": s, "end_line": e, "explanation": expl})
    out.extend(src[cursor - 1:])

    if n >= 30 and removed > n * 0.6:
        raise FixError("The AI wanted to rewrite most of the file, so it was rejected to stay safe.")
    return "".join(out), applied


def _balance(code):
    c = _TOKEN_RE.sub(" ", code)
    return [c.count("{") - c.count("}"), c.count("(") - c.count(")"), c.count("[") - c.count("]")]


def check_syntax(ext, before, after):
    """
    Cheap sanity check that a patch didn't break a file that was fine before.
    Returns (ok, warning). Only rejects when `before` was valid — if the file
    was already broken (that may be the bug), we let the fix through.
    """
    if ext == ".py":
        try:
            ast.parse(before)
        except (SyntaxError, ValueError):
            try:
                ast.parse(after)
                return True, ""
            except (SyntaxError, ValueError) as e:
                return True, f"The file still has a syntax error near line {getattr(e, 'lineno', '?')}."
        try:
            ast.parse(after)
        except (SyntaxError, ValueError) as e:
            return False, f"The AI's edit would introduce a Python syntax error (line {getattr(e, 'lineno', '?')})."
        return True, ""
    if ext in BRACE_EXT:
        if not any(_balance(before)) and any(_balance(after)):
            return False, "The AI's edit would leave unbalanced brackets in the file."
    return True, ""


def make_diff(name, before, after):
    diff = "".join(difflib.unified_diff(
        split_lines(before), split_lines(after), fromfile=f"a/{name}", tofile=f"b/{name}", n=3))
    if len(diff) > MAX_DIFF_CHARS:
        diff = diff[:MAX_DIFF_CHARS] + "\n… diff truncated …\n"
    return diff


def _sha(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode("utf-8")).hexdigest()


# ─────────────────────────────────────────────────────────────────────────────
#  Access, usage budget, planning
# ─────────────────────────────────────────────────────────────────────────────
def _load_upload(db, upload_id, user_id):
    from bson import ObjectId
    try:
        rec = db.uploads.find_one({"_id": ObjectId(upload_id)})
    except Exception:
        rec = None
    if not rec:
        return None, ("Upload not found", 404)
    if rec.get("user_id") != user_id:
        tid = rec.get("team_id")
        if not (tid and is_team_member(db, user_id, tid)):
            return None, ("You don't have access to this file", 403)
    return rec, None


def _daily_used(db, user_id):
    doc = db.ai_usage.find_one({"user_id": user_id, "day": _today()})
    return int(doc.get("files", 0)) if doc else 0


def _reserve_call(db, user_id):
    """Atomically take one unit of today's budget. False if the user is out."""
    key = {"user_id": user_id, "day": _today()}
    doc = db.ai_usage.find_one_and_update(
        key, {"$inc": {"files": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    if doc["files"] > config.AI_FIX_DAILY_FILES:
        db.ai_usage.update_one(key, {"$inc": {"files": -1}})
        return False
    return True


def _refund_call(db, user_id):
    db.ai_usage.update_one({"user_id": user_id, "day": _today()}, {"$inc": {"files": -1}})


def _record_tokens(db, user_id, tin, tout):
    db.ai_usage.update_one({"user_id": user_id, "day": _today()},
                           {"$inc": {"input_tokens": tin, "output_tokens": tout}})


def _safe_member(name):
    parts = name.replace("\\", "/").split("/")
    if name.startswith("/") or ".." in parts:
        return False
    return not any(p.lower() in SKIP_DIRS for p in parts[:-1])


def _members(rec):
    """[(path, size)] for every file in the upload (zip entries, or the one file)."""
    if rec.get("file_type", "").upper() == "ZIP":
        fp = rec.get("file_path", "")
        if not os.path.exists(fp):
            return []
        with zipfile.ZipFile(fp, "r") as zf:
            return [(i.filename, i.file_size) for i in zf.infolist()
                    if not i.is_dir() and _safe_member(i.filename)]
    return [(rec["filename"], rec.get("file_size", 0))]


def build_plan(db, rec, requested, user_id):
    """
    Decide which files will be sent to Claude, without spending anything.
    requested=None → "fix all": for a zip only ML-flagged files, for a single
    file that file. requested=[paths] → exactly those files (user's choice).
    """
    flagged = {}
    for b in db.bugs.find({"analysis_id": rec.get("analysis_id"), "status": {"$nin": RESOLVED}}):
        flagged.setdefault(Path(b.get("file", "")).name, []).append(b)

    is_zip = rec.get("file_type", "").upper() == "ZIP"
    members = _members(rec)
    by_path = {p: s for p, s in members}
    by_base = {}
    for p, _ in members:
        by_base.setdefault(Path(p).name, p)

    if requested is None:
        explicit = not is_zip
        candidates = [p for p, _ in members] if explicit else \
                     [p for p, _ in members if Path(p).name in flagged]
    else:
        explicit = True
        candidates, seen = [], set()
        for r in requested:
            p = r if r in by_path else by_base.get(Path(str(r)).name)
            if p and p not in seen:
                seen.add(p)
                candidates.append(p)

    targets, skipped = [], []
    for p in candidates:
        name = Path(p).name
        ext = Path(p).suffix.lower()
        size = by_path.get(p, 0)
        bugs = flagged.get(name, [])
        if ext not in FIXABLE_EXT:
            skipped.append({"path": p, "name": name, "reason": "Not a source-code file the AI can fix"})
        elif size > config.AI_FIX_MAX_BYTES:
            skipped.append({"path": p, "name": name,
                            "reason": f"Too large for AI fixing ({size // 1024} KB, limit {config.AI_FIX_MAX_BYTES // 1024} KB)"})
        else:
            targets.append({
                "path": p, "name": name, "size": size, "explicit": explicit,
                "bugs": [{"type": b.get("type", ""), "severity": b.get("severity", ""),
                          "probability": b.get("defect_probability", 0),
                          "line": b.get("line_number", 0)} for b in bugs[:5]],
                "bug_count": len(bugs),
            })

    if requested is None and not explicit:   # keep the worst files if we must cut
        targets.sort(key=lambda t: min((SEVERITY_RANK.get(b["severity"], 2) for b in t["bugs"]), default=2))

    daily_left = max(0, config.AI_FIX_DAILY_FILES - _daily_used(db, user_id))
    limit = min(config.AI_FIX_MAX_FILES, daily_left)
    for t in targets[limit:]:
        why = "Daily AI Bug Fixer limit reached" if daily_left < config.AI_FIX_MAX_FILES \
              else f"Over the {config.AI_FIX_MAX_FILES}-files-per-run limit — run again for the rest"
        skipped.append({"path": t["path"], "name": t["name"], "reason": why})
    targets = targets[:limit]

    return {
        "targets": targets,
        "skipped": skipped,
        "flagged_total": len(flagged),
        "daily_remaining": daily_left,
        "max_files": config.AI_FIX_MAX_FILES,
    }


# ─────────────────────────────────────────────────────────────────────────────
#  The Claude call
# ─────────────────────────────────────────────────────────────────────────────
def _hint_text(bugs):
    if not bugs:
        return "The user explicitly asked for this file to be reviewed (the ML model did not flag it)."
    lines = []
    for b in bugs:
        conf = f"{float(b['probability']) * 100:.0f}% confidence" if b.get("probability") else "unknown confidence"
        lines.append(f"- {b.get('severity') or 'Medium'} {b.get('type') or 'Logical'} issue, {conf}, "
                     f"estimated near line {b.get('line') or '?'} (estimate only)")
    return "\n".join(lines)


def _call_claude(name, ext, lines, bugs):
    lang = LANG_NAMES.get(ext, ext.lstrip("."))
    user = (f"File: {name}  ({len(lines)} lines, {lang})\n"
            f"ML hints:\n{_hint_text(bugs)}\n\n"
            f"Source (each line prefixed with its line number and \"| \"):\n{numbered_view(lines)}")
    with _api_slots:
        return claude_client.create(
            model=config.CLAUDE_FIX_MODEL,
            max_tokens=10000,
            system=FIX_SYSTEM,
            messages=[{"role": "user", "content": user}],
            output_config={"effort": "medium",
                           "format": {"type": "json_schema", "schema": FIX_SCHEMA}},
        )


def _parse_reply(resp):
    import json
    if resp.stop_reason == "refusal":
        raise FixError("Claude declined to modify this file.")
    if resp.stop_reason == "max_tokens":
        raise FixError("The file is too complex to fix in one pass. Try fixing it manually or in parts.")
    try:
        data = json.loads(claude_client.response_text(resp))
        fixes = data["fixes"]
        if not isinstance(fixes, list):
            raise ValueError
        return str(data.get("summary", ""))[:300], fixes
    except (ValueError, KeyError, TypeError):
        raise FixError("The AI's reply couldn't be understood. Please try again.")


# ─────────────────────────────────────────────────────────────────────────────
#  Job runner
# ─────────────────────────────────────────────────────────────────────────────
def _resolve_bugs(db, analysis_id, name, status, job_id, extra):
    """Move a file's unresolved bugs to `status`. Returns {bug_id: previous_status} (for undo)."""
    prev, ids = {}, []
    for b in db.bugs.find({"analysis_id": analysis_id, "file": name, "status": {"$nin": RESOLVED}}, {"status": 1}):
        prev[str(b["_id"])] = b.get("status", "Open")
        ids.append(b["_id"])
    if ids:
        db.bugs.update_many({"_id": {"$in": ids}}, {"$set": {
            "status": status, "ai_fix_job": job_id, "updated_at": _now(), **extra}})
    return prev


def _remember_review(db, upload_id, sha, result, entry, job_id):
    """Record "the AI reviewed exactly this content" (result: fixed | clean)."""
    db.ai_reviews.update_one(
        {"_id": f"{upload_id}:{sha}"},
        {"$set": {"upload_id": upload_id, "sha": sha, "result": result, "name": entry["name"],
                  "path": entry["path"], "job_id": job_id, "created_at": _now()}},
        upsert=True)


def reapply_ai_reviews(db, rec, analysis_id):
    """
    The ML model only reads code metrics, so a (re)scan can flag code the AI Bug Fixer
    already reviewed. For every file whose CURRENT content is exactly what the AI
    reviewed, keep the AI's verdict on the fresh bugs (Fixed / Close). Edited files
    don't match, so they are judged fresh.
    """
    upload_id, changed = str(rec["_id"]), 0
    for rv in db.ai_reviews.find({"upload_id": upload_id}):
        try:
            abs_path, _d, err = _resolve_edit_path(rec, upload_id, rv["path"])
            if err:
                continue
            with open(abs_path, "rb") as fh:
                if _sha(fh.read()) != rv["sha"]:
                    continue
        except OSError:
            continue
        fixed = rv["result"] == "fixed"
        res = db.bugs.update_many(
            {"analysis_id": analysis_id, "file": rv["name"], "status": {"$nin": RESOLVED}},
            {"$set": {"status": "Fixed" if fixed else "Close", "ai_fix_job": rv.get("job_id"), "updated_at": _now(),
                      **({"fixed_by": "ai_fix"} if fixed else {"closed_by": "ai_review", "resolution": "ai_no_issue"})}})
        changed += res.modified_count
    return changed


def _update_file(db, job_id, idx, **fields):
    sets = {f"files.{idx}.{k}": v for k, v in fields.items()}
    sets["updated_at"] = _now()
    db.ai_fix_jobs.update_one({"_id": job_id}, {"$set": sets})


def _process_file(job_id, idx, entry, rec, job):
    db = get_db()
    up = lambda **f: _update_file(db, job_id, idx, **f)
    up(status="fixing")

    abs_path, _display, err = _resolve_edit_path(rec, job["upload_id"], entry["path"])
    if err:
        return up(status="failed", reason=err)

    with open(abs_path, "rb") as fh:
        raw = fh.read()
    if b"\x00" in raw[:4096]:
        return up(status="skipped", reason="Binary file")
    has_bom = raw.startswith(b"\xef\xbb\xbf")
    try:
        text = raw[3:].decode("utf-8") if has_bom else raw.decode("utf-8")
    except UnicodeDecodeError:
        return up(status="skipped", reason="Unsupported text encoding (UTF-8 only)")

    lines = split_lines(text)
    if len(lines) > config.AI_FIX_MAX_LINES:
        return up(status="skipped", reason=f"Too long for AI fixing ({len(lines)} lines, limit {config.AI_FIX_MAX_LINES})")
    if not text.strip():
        return up(status="skipped", reason="File is empty")

    ext = Path(entry["path"]).suffix.lower()
    cache_key = _sha(f"{PROMPT_VERSION}|{config.CLAUDE_FIX_MODEL}|{ext}|{_hint_text(entry['bugs'])}|{text}")
    cached = db.ai_fix_cache.find_one({"_id": cache_key})

    if cached:
        summary, fixes, from_cache = cached["summary"], cached["fixes"], True
    else:
        if not _reserve_call(db, job["user_id"]):
            return up(status="skipped", reason="Daily AI Bug Fixer limit reached")
        try:
            resp = _call_claude(entry["name"], ext, lines, entry["bugs"])
        except Exception as exc:                       # network / quota / auth …
            _refund_call(db, job["user_id"])
            return up(status="failed", reason=claude_client.friendly_error(exc))
        tin, tout = claude_client.usage_tokens(resp)
        _record_tokens(db, job["user_id"], tin, tout)
        summary, fixes = _parse_reply(resp)
        from_cache = False
        up(tokens_in=tin, tokens_out=tout)

    new_text, applied = apply_fixes(text, fixes)
    ok, warning = check_syntax(ext, text, new_text)
    if not ok:
        return up(status="failed", reason=warning)

    # Only well-formed results are cached, so a bad reply is retried next time.
    if not from_cache:
        db.ai_fix_cache.update_one(
            {"_id": cache_key},
            {"$set": {"summary": summary, "fixes": fixes, "created_dt": datetime.utcnow()}},
            upsert=True)

    if not applied or new_text == text:
        # The AI read the WHOLE file and found no real defect: the ML flag was a false
        # positive, so close it — otherwise Reports / Code Viewer would keep showing a
        # "bug" the AI just said isn't there.
        prev = _resolve_bugs(db, job["analysis_id"], entry["name"], "Close", job_id,
                             {"closed_by": "ai_review", "resolution": "ai_no_issue"})
        _remember_review(db, job["upload_id"], _sha(raw), "clean", entry, job_id)
        return up(status="unchanged", summary=summary or "No real bugs found in this file.",
                  from_cache=from_cache, reason="", prev_bug_status=prev, review_sha=_sha(raw))

    # Back up, then write atomically (temp file + replace).
    backup_dir = os.path.join(config.AI_FIX_BACKUP_DIR, job_id)
    os.makedirs(backup_dir, exist_ok=True)
    backup_path = os.path.join(backup_dir, f"{idx}_{entry['name']}")
    with open(backup_path, "wb") as fh:
        fh.write(raw)

    new_bytes = (b"\xef\xbb\xbf" if has_bom else b"") + new_text.encode("utf-8")
    tmp_path = abs_path + ".aifix.tmp"
    with open(tmp_path, "wb") as fh:
        fh.write(new_bytes)
    os.replace(tmp_path, abs_path)

    # Mark this file's bugs as Fixed (remember the old status for undo).
    prev = _resolve_bugs(db, job["analysis_id"], entry["name"], "Fixed", job_id,
                         {"fixed_by": "ai_fix", "fixed_at": _now()})
    _remember_review(db, job["upload_id"], _sha(new_bytes), "fixed", entry, job_id)

    removed = sum(a["end_line"] - a["start_line"] + 1 for a in applied)
    up(status="fixed", summary=summary, fixes=applied, from_cache=from_cache,
       backup=backup_path, after_sha=_sha(new_bytes), review_sha=_sha(new_bytes), prev_bug_status=prev,
       diff=make_diff(entry["name"], text, new_text), lines_changed=removed,
       warning=warning, reason="")

    analysis = db.analysis.find_one({"_id": job["analysis_id"]}) or {}
    _log_activity(db, job["upload_id"], job["analysis_id"], job["user_id"], job["user_name"],
                  "ai_fix", entry["name"], len(prev), 0,
                  analysis.get("total_bugs", 0), analysis.get("critical_bugs", 0))


def _safe_process(job_id, idx, entry, rec, job):
    db = get_db()
    try:
        _process_file(job_id, idx, entry, rec, job)
    except FixError as exc:
        _update_file(db, job_id, idx, status="failed", reason=str(exc))
    except Exception as exc:                            # never let one file kill the job
        print(f"[ai_fix] {job_id} file {idx} crashed: {exc!r}")
        _update_file(db, job_id, idx, status="failed", reason="Unexpected error while fixing this file.")
    # every open page refetches itself, so bugs/statuses update live as files finish
    notify_bugs_changed(db, job["user_id"], job.get("team_id"), job["upload_id"], "ai_fix")


def _run_job(job_id):
    db = get_db()
    job = db.ai_fix_jobs.find_one({"_id": job_id})
    try:
        from bson import ObjectId
        rec = db.uploads.find_one({"_id": ObjectId(job["upload_id"])})
        with ThreadPoolExecutor(max_workers=max(1, config.AI_FIX_WORKERS)) as pool:
            for fut in [pool.submit(_safe_process, job_id, i, f, rec, job) for i, f in enumerate(job["files"])]:
                fut.result()
        status = "completed"
    except Exception as exc:
        print(f"[ai_fix] job {job_id} failed: {exc!r}")
        status = "failed"

    final = db.ai_fix_jobs.find_one({"_id": job_id})
    counts = {"fixed": 0, "unchanged": 0, "skipped": 0, "failed": 0}
    tin = tout = 0
    for f in final["files"]:
        counts[f["status"]] = counts.get(f["status"], 0) + 1
        tin += f.get("tokens_in", 0)
        tout += f.get("tokens_out", 0)
    db.ai_fix_jobs.update_one({"_id": job_id}, {"$set": {
        "status": status, "totals": {**counts, "tokens_in": tin, "tokens_out": tout},
        "finished_at": _now(), "updated_at": _now()}})
    try:
        push_notification(
            db, job["user_id"], "ai_fix", "AI Bug Fixer finished",
            f"{counts['fixed']} of {len(final['files'])} file(s) fixed in {job['filename']}",
            {"upload_id": job["upload_id"], "job_id": job_id})
    except Exception:
        pass


def _public_job(job):
    """Job as the UI needs it (no diff bodies, no server paths)."""
    out = {k: job.get(k) for k in ("status", "filename", "upload_id", "created_at", "updated_at",
                                   "finished_at", "totals", "skipped")}
    out["job_id"] = job["_id"]
    out["files"] = []
    for f in job.get("files", []):
        out["files"].append({k: f.get(k) for k in (
            "path", "name", "status", "reason", "summary", "fixes", "bug_count", "warning",
            "from_cache", "lines_changed", "undone")})
        out["files"][-1]["resolved_bugs"] = len(f.get("prev_bug_status") or {})
    return out


def _expire_stale(db, job):
    if job.get("status") != "running":
        return job
    try:
        last = datetime.fromisoformat(job.get("updated_at") or job["created_at"])
    except Exception:
        return job
    if datetime.utcnow() - last > timedelta(minutes=STALE_JOB_MINUTES):
        files = job.get("files", [])
        sets = {"status": "failed", "finished_at": _now()}
        for i, f in enumerate(files):
            if f["status"] in ("queued", "fixing"):
                sets[f"files.{i}.status"] = "failed"
                sets[f"files.{i}.reason"] = "Interrupted (the server restarted). Please run again."
        db.ai_fix_jobs.update_one({"_id": job["_id"]}, {"$set": sets})
        return db.ai_fix_jobs.find_one({"_id": job["_id"]})
    return job


def _job_for_user(db, job_id, user_id):
    job = db.ai_fix_jobs.find_one({"_id": job_id})
    if not job:
        return None, ("Job not found", 404)
    if job["user_id"] != user_id and not (job.get("team_id") and is_team_member(db, user_id, job["team_id"])):
        return None, ("You don't have access to this job", 403)
    return _expire_stale(db, job), None


def cleanup_upload(db, upload_id):
    """Called when an upload is permanently deleted: drop its jobs + backed-up code."""
    for job in db.ai_fix_jobs.find({"upload_id": upload_id}, {"_id": 1}):
        shutil.rmtree(os.path.join(config.AI_FIX_BACKUP_DIR, job["_id"]), ignore_errors=True)
    db.ai_fix_jobs.delete_many({"upload_id": upload_id})
    db.ai_reviews.delete_many({"upload_id": upload_id})


# ─────────────────────────────────────────────────────────────────────────────
#  Routes
# ─────────────────────────────────────────────────────────────────────────────
def _err(msg, status, **extra):
    return jsonify({"error": msg, **extra}), status


# ── GET /api/ai-fix/status?user_id= ──────────────────────────────────────────
@ai_fix_bp.route("/status", methods=["GET"])
def status():
    user_id = request.args.get("user_id", "")
    db = get_db()
    ok, reason = claude_client.availability()
    return jsonify({
        "subscribed"   : bool(user_id) and is_user_verified(db, user_id),
        "configured"   : ok,
        "reason"       : reason,
        "daily_limit"  : config.AI_FIX_DAILY_FILES,
        "daily_used"   : _daily_used(db, user_id) if user_id else 0,
        "max_files"    : config.AI_FIX_MAX_FILES,
    }), 200


# ── POST /api/ai-fix/plan ────────────────────────────────────────────────────
# Free (no AI call): which files WOULD be sent, and why others are skipped.
@ai_fix_bp.route("/plan", methods=["POST"])
def plan():
    try:
        data = request.get_json() or {}
        user_id, upload_id = data.get("user_id", ""), data.get("upload_id", "")
        paths = data.get("paths")
        db = get_db()
        rec, e = _load_upload(db, upload_id, user_id)
        if e:
            return _err(*e)
        result = build_plan(db, rec, paths if isinstance(paths, list) else None, user_id)
        result["filename"] = rec["filename"]
        result["is_zip"] = rec.get("file_type", "").upper() == "ZIP"
        return jsonify(result), 200
    except Exception as exc:
        return _err(str(exc), 500)


# ── POST /api/ai-fix/start ───────────────────────────────────────────────────
@ai_fix_bp.route("/start", methods=["POST"])
def start():
    try:
        data = request.get_json() or {}
        user_id   = data.get("user_id", "")
        user_name = data.get("user_name", "Someone")
        upload_id = data.get("upload_id", "")
        paths     = data.get("paths")

        db = get_db()
        if not user_id or not is_user_verified(db, user_id):
            return _err("AI Bug Fixer is a Bug Plus feature. Upgrade to use it.", 403, code="bug_plus_required")
        ok, reason = claude_client.availability()
        if not ok:
            msg = ("AI Bug Fixer isn't switched on yet — the Claude API key hasn't been added to the server."
                   if reason == "no_key" else
                   "AI Bug Fixer needs a newer anthropic package on the server (pip install -r requirements.txt).")
            return _err(msg, 503, code="ai_unavailable")

        rec, e = _load_upload(db, upload_id, user_id)
        if e:
            return _err(*e)

        running = db.ai_fix_jobs.find_one({"upload_id": str(rec["_id"]), "status": "running"})
        if running and _expire_stale(db, running).get("status") == "running":
            return _err("An AI fix is already running for this file. Please wait for it to finish.", 409,
                        code="already_running", job_id=running["_id"])

        result = build_plan(db, rec, paths if isinstance(paths, list) else None, user_id)
        if not result["targets"]:
            why = "Daily AI Bug Fixer limit reached." if result["daily_remaining"] <= 0 else \
                  "No fixable files found. The ML model didn't flag any source files — select files manually to have the AI review them."
            return _err(why, 400, code="nothing_to_fix", skipped=result["skipped"])

        job_id = uuid.uuid4().hex
        db.ai_fix_jobs.insert_one({
            "_id": job_id,
            "upload_id": str(rec["_id"]),
            "analysis_id": rec.get("analysis_id"),
            "team_id": rec.get("team_id"),
            "user_id": user_id,
            "user_name": user_name,
            "filename": rec["filename"],
            "status": "running",
            "model": config.CLAUDE_FIX_MODEL,
            "created_at": _now(),
            "updated_at": _now(),
            "skipped": result["skipped"],
            "files": [{"path": t["path"], "name": t["name"], "status": "queued", "reason": "",
                       "bug_count": t["bug_count"], "bugs": t["bugs"]} for t in result["targets"]],
        })
        threading.Thread(target=_run_job, args=(job_id,), daemon=True, name=f"ai-fix-{job_id[:8]}").start()
        return jsonify({"job_id": job_id, "files": len(result["targets"]), "skipped": len(result["skipped"])}), 202
    except Exception as exc:
        return _err(str(exc), 500)


# ── GET /api/ai-fix/job/<job_id>?user_id= ────────────────────────────────────
@ai_fix_bp.route("/job/<job_id>", methods=["GET"])
def get_job(job_id):
    try:
        db = get_db()
        job, e = _job_for_user(db, job_id, request.args.get("user_id", ""))
        if e:
            return _err(*e)
        return jsonify(_public_job(job)), 200
    except Exception as exc:
        return _err(str(exc), 500)


# ── GET /api/ai-fix/latest?upload_id=&user_id= ───────────────────────────────
@ai_fix_bp.route("/latest", methods=["GET"])
def latest():
    try:
        db = get_db()
        user_id, upload_id = request.args.get("user_id", ""), request.args.get("upload_id", "")
        rec, e = _load_upload(db, upload_id, user_id)
        if e:
            return _err(*e)
        job = db.ai_fix_jobs.find_one({"upload_id": str(rec["_id"])}, sort=[("created_at", -1)])
        if not job:
            return jsonify({"job": None}), 200
        return jsonify({"job": _public_job(_expire_stale(db, job))}), 200
    except Exception as exc:
        return _err(str(exc), 500)


# ── GET /api/ai-fix/job/<job_id>/diff?path=&user_id= ─────────────────────────
@ai_fix_bp.route("/job/<job_id>/diff", methods=["GET"])
def get_diff(job_id):
    try:
        db = get_db()
        job, e = _job_for_user(db, job_id, request.args.get("user_id", ""))
        if e:
            return _err(*e)
        path = request.args.get("path", "")
        for f in job.get("files", []):
            if f["path"] == path:
                return jsonify({"path": path, "diff": f.get("diff", "")}), 200
        return _err("File not found in this job", 404)
    except Exception as exc:
        return _err(str(exc), 500)


# ── POST /api/ai-fix/job/<job_id>/undo ───────────────────────────────────────
# Restores the pre-fix file from the backup and re-opens its bugs. Refuses if
# the file was edited after the fix (we'd destroy those edits) unless force.
@ai_fix_bp.route("/job/<job_id>/undo", methods=["POST"])
def undo(job_id):
    try:
        from bson import ObjectId
        data = request.get_json() or {}
        user_id, user_name = data.get("user_id", ""), data.get("user_name", "Someone")
        paths, force = data.get("paths"), bool(data.get("force"))

        db = get_db()
        job, e = _job_for_user(db, job_id, user_id)
        if e:
            return _err(*e)
        if job.get("status") == "running":
            return _err("Wait for the AI fix to finish before undoing it.", 409)
        rec = db.uploads.find_one({"_id": ObjectId(job["upload_id"])})
        if not rec:
            return _err("The original upload no longer exists", 404)

        restored, conflicts = [], []
        for i, f in enumerate(job["files"]):
            is_fix   = f["status"] == "fixed"
            is_close = f["status"] == "unchanged" and bool(f.get("prev_bug_status"))   # AI closed ML false positives
            if not (is_fix or is_close) or f.get("undone"):
                continue
            if isinstance(paths, list) and f["path"] not in paths:
                continue

            if is_fix:
                abs_path, _d, err = _resolve_edit_path(rec, job["upload_id"], f["path"])
                if err or not f.get("backup") or not os.path.exists(f["backup"]):
                    conflicts.append({"path": f["path"], "reason": err or "Backup no longer available"})
                    continue
                with open(abs_path, "rb") as fh:
                    current = fh.read()
                if _sha(current) != f.get("after_sha") and not force:
                    conflicts.append({"path": f["path"], "reason": "edited_since", "name": f["name"]})
                    continue
                with open(f["backup"], "rb") as fh:
                    original = fh.read()
                tmp_path = abs_path + ".aifix.tmp"
                with open(tmp_path, "wb") as fh:
                    fh.write(original)
                os.replace(tmp_path, abs_path)

            # re-open the bugs (works for both: "fixed" -> back to what they were, "closed" -> re-opened),
            # including any copies a later ML re-scan made in the current analysis
            for bug_id, old_status in (f.get("prev_bug_status") or {}).items():
                db.bugs.update_one({"_id": ObjectId(bug_id), "ai_fix_job": job_id}, {
                    "$set": {"status": old_status, "updated_at": _now()},
                    "$unset": {"fixed_by": "", "fixed_at": "", "ai_fix_job": "", "closed_by": "", "resolution": ""}})
            db.bugs.update_many(
                {"analysis_id": rec.get("analysis_id"), "file": f["name"], "ai_fix_job": job_id},
                {"$set": {"status": "Open", "updated_at": _now()},
                 "$unset": {"fixed_by": "", "fixed_at": "", "ai_fix_job": "", "closed_by": "", "resolution": ""}})
            if f.get("review_sha"):                         # the AI's verdict no longer applies
                db.ai_reviews.delete_one({"_id": f"{job['upload_id']}:{f['review_sha']}"})
            _update_file(db, job_id, i, undone=True)
            _log_activity(db, job["upload_id"], job["analysis_id"], user_id, user_name,
                          "ai_fix_undo", f["name"], 0, len(f.get("prev_bug_status") or {}), 0, 0)
            restored.append(f["path"])

        if restored:
            notify_bugs_changed(db, job["user_id"], job.get("team_id"), job["upload_id"], "ai_fix_undo")
        return jsonify({"restored": restored, "conflicts": conflicts}), 200
    except Exception as exc:
        return _err(str(exc), 500)
