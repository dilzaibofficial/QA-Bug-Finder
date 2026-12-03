"""
Buggy Bot — the floating assistant on the sign-in / sign-up pages.

It is public (no login), so it is the one endpoint a stranger could use to
burn the owner's Claude credits. Defences, in order:
  1. per-IP messages-per-minute limit (also applies to free FAQ answers)
  2. free FAQ layer first (bot_kb.local_answer) — no API call at all
  3. per-IP and global daily caps on actual Claude calls
  4. tiny input/history windows and a small reply cap on the cheapest model
Replies are streamed (Server-Sent Events) so text appears as it is written.
"""
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta

from flask import Blueprint, Response, jsonify, request, stream_with_context
from pymongo import ReturnDocument

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import bot_kb
import claude_client
import config
from db import get_db

bot_bp = Blueprint("bot", __name__)

MAX_MESSAGE_CHARS = 1200
MAX_HISTORY_MESSAGES = 6
MAX_HISTORY_CHARS = 700
MAX_NAME_CHARS = 30

_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_BLANKS = re.compile(r"\n{3,}")


def _clean(text, limit):
    text = _CTRL.sub("", str(text or "")).strip()
    return _BLANKS.sub("\n\n", text)[:limit]


def _clean_name(name):
    # letters, spaces, apostrophes, hyphens, dots — enough for any real name
    name = re.sub(r"[^\w\s'.\-]", "", str(name or ""), flags=re.UNICODE).strip()
    return re.sub(r"\s+", " ", name)[:MAX_NAME_CHARS]


def _client_ip():
    fwd = request.headers.get("X-Forwarded-For", "")
    return (fwd.split(",")[0].strip() or request.remote_addr or "unknown")


def _hit(db, key, limit, window_seconds):
    """Atomic fixed-window counter. True while the caller is still under `limit`."""
    window = int(time.time() // window_seconds)
    doc = db.bot_rate.find_one_and_update(
        {"_id": f"{key}:{window}"},
        {"$inc": {"n": 1},
         "$setOnInsert": {"expires_dt": datetime.utcnow() + timedelta(seconds=window_seconds * 2)}},
        upsert=True, return_document=ReturnDocument.AFTER)
    return doc["n"] <= limit


def _sse(payload):
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _sse_response(generator):
    return Response(
        stream_with_context(generator),
        mimetype="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


def _one_shot(text, source):
    def gen():
        yield _sse({"t": "delta", "text": text})
        yield _sse({"t": "done", "source": source})
    return _sse_response(gen())


def _build_messages(history, message, name):
    """Last few turns + the new message, alternating roles, starting with 'user'."""
    msgs = []
    for h in (history or [])[-MAX_HISTORY_MESSAGES:]:
        if not isinstance(h, dict) or h.get("role") not in ("user", "assistant"):
            continue
        content = _clean(h.get("content"), MAX_HISTORY_CHARS)
        if content:
            msgs.append({"role": h["role"], "content": content})
    while msgs and msgs[0]["role"] != "user":
        msgs.pop(0)
    tag = f"[Visitor name: {name}]\n" if name else ""
    msgs.append({"role": "user", "content": tag + message})
    return msgs


def _record_usage(db, tin, tout):
    try:
        db.ai_usage.update_one({"user_id": "__bot__", "day": datetime.utcnow().strftime("%Y-%m-%d")},
                               {"$inc": {"files": 1, "input_tokens": tin, "output_tokens": tout}}, upsert=True)
    except Exception:
        pass


# ── POST /api/bot/chat   {name, message, history:[{role,content}]} ───────────
@bot_bp.route("/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True) or {}
    message = _clean(data.get("message"), MAX_MESSAGE_CHARS)
    name = _clean_name(data.get("name"))
    if not message:
        return jsonify({"error": "Please type a message."}), 400

    db = get_db()
    ip = _client_ip()

    if not _hit(db, f"min:{ip}", config.BOT_PER_MINUTE, 60):
        return jsonify({"error": "You're sending messages too fast. Please wait a moment."}), 429

    # 1) free FAQ layer — no tokens, instant
    quick = bot_kb.local_answer(message)
    if quick:
        return _one_shot(quick, "local")

    # 2) Claude, if it's configured
    ok, _reason = claude_client.availability()
    if not ok:
        return _one_shot(bot_kb.fallback_reply(name), "fallback")

    if not (_hit(db, f"day:{ip}", config.BOT_AI_PER_DAY, 86400)
            and _hit(db, "day:all", config.BOT_AI_DAILY_CAP, 86400)):
        return _one_shot(bot_kb.limit_reply(), "limit")

    messages = _build_messages(data.get("history"), message, name)

    def generate():
        tin = tout = 0
        try:
            for kind, value in claude_client.stream(
                model=config.CLAUDE_BOT_MODEL,
                max_tokens=config.BOT_MAX_REPLY_TOKENS,
                # Static system prompt first + cache breakpoint: later messages read it
                # at ~10% of the normal input price (and faster).
                system=[{"type": "text", "text": bot_kb.SYSTEM_PROMPT, "cache_control": {"type": "ephemeral"}}],
                messages=messages,
                thinking={"type": "disabled"},        # chat doesn't need hidden reasoning tokens
                output_config={"effort": "low"},
            ):
                if kind == "text":
                    yield _sse({"t": "delta", "text": value})
                else:
                    tin, tout = claude_client.usage_tokens(value)
                    if value.stop_reason == "refusal":
                        yield _sse({"t": "delta", "text": "Sorry, I can't help with that one. "
                                                          "Ask me about Bug Detector, bugs or code files instead."})
            yield _sse({"t": "done", "source": "ai"})
        except GeneratorExit:
            raise                                   # visitor closed the chat mid-reply
        except Exception as exc:
            print(f"[bot] Claude error: {exc!r}")
            yield _sse({"t": "error", "message": claude_client.friendly_error(exc)})
        finally:
            if tin or tout:
                _record_usage(db, tin, tout)

    return _sse_response(generate())
