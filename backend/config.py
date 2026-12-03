import os

MONGO_URI   = os.environ.get("MONGO_URI", "mongodb://localhost:27017")
DB_NAME     = "bug_detector"
UPLOAD_DIR  = os.path.join(os.path.dirname(os.path.dirname(__file__)), "uploads")
SECRET_KEY  = os.environ.get("SECRET_KEY", "fyp_bug_detector_secret_2026")
MAX_FILE_MB = 50

ALLOWED_EXT = {'.zip', '.java', '.py', '.js', '.ts',
               '.log', '.txt', '.cpp', '.c', '.cs'}

# Load .env manually (no python-dotenv needed)
_env_path = os.path.join(os.path.dirname(__file__), ".env")
if os.path.exists(_env_path):
    with open(_env_path) as _f:
        for _line in _f:
            _line = _line.strip()
            if _line and not _line.startswith("#") and "=" in _line:
                _k, _v = _line.split("=", 1)
                os.environ.setdefault(_k.strip(), _v.strip())

CLAUDE_API_KEY = os.environ.get("CLAUDE_API_KEY", "")
STRIPE_SECRET_KEY = os.environ.get("STRIPE_SECRET_KEY", "")
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")

# Where Stripe Checkout redirects the browser back to after payment. Must be
# the real deployed frontend URL in production (e.g. https://qa-bug-finder.
# vercel.app) — Render never sets this by itself, it has to be added there.
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:3000")

# Optional — password-reset emails. Leave unset in dev: forgot-password then
# returns the OTP directly in the API response instead of emailing it.
SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASS = os.environ.get("SMTP_PASS", "")
SMTP_FROM = os.environ.get("SMTP_FROM", "") or SMTP_USER

def _env_int(name, default):
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


# ── Claude-powered features (AI Bug Fixer + Buggy Bot) ─────────────────────────
# Both default to the cheapest current model. If fixes aren't good enough on
# hard bugs, set CLAUDE_FIX_MODEL=claude-sonnet-5-5 on Render — no code change.
CLAUDE_FIX_MODEL = os.environ.get("CLAUDE_FIX_MODEL", "claude-haiku-5-5")
CLAUDE_BOT_MODEL = os.environ.get("CLAUDE_BOT_MODEL", "claude-haiku-5-5")

# AI Bug Fixer credit guards — every limit is an env override.
AI_FIX_MAX_FILES   = _env_int("AI_FIX_MAX_FILES", 30)        # files per job
AI_FIX_MAX_LINES   = _env_int("AI_FIX_MAX_LINES", 1500)      # larger files are skipped
AI_FIX_MAX_BYTES   = _env_int("AI_FIX_MAX_BYTES", 120_000)
AI_FIX_DAILY_FILES = _env_int("AI_FIX_DAILY_FILES", 80)      # per user per UTC day
AI_FIX_WORKERS     = _env_int("AI_FIX_WORKERS", 3)           # parallel files per job
AI_FIX_BACKUP_DIR  = os.path.join(UPLOAD_DIR, "_ai_fix_backups")

# Buggy Bot credit guards. The bot is public (no login), so it is rate limited.
BOT_PER_MINUTE   = _env_int("BOT_PER_MINUTE", 10)            # messages / IP / minute
BOT_AI_PER_DAY   = _env_int("BOT_AI_PER_DAY", 40)            # Claude calls / IP / day
BOT_AI_DAILY_CAP = _env_int("BOT_AI_DAILY_CAP", 3000)        # Claude calls / day, all visitors
BOT_MAX_REPLY_TOKENS = _env_int("BOT_MAX_REPLY_TOKENS", 450)

os.makedirs(UPLOAD_DIR, exist_ok=True)
