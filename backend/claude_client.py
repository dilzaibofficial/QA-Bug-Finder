"""
Shared Claude (Anthropic) client for the AI Bug Fixer and Buggy Bot.

Everything that talks to Claude goes through here so there is exactly one
place that knows how to build the client, detect "not configured yet" (no
API key / outdated SDK) and cope with per-model parameter differences.
"""
import threading

import config

_PLACEHOLDERS = {"", "your_claude_api_key_here"}
_client = None
_lock = threading.Lock()


def _sdk_major():
    try:
        import anthropic
        return int(str(anthropic.__version__).split(".")[0])
    except Exception:
        return 0


def availability():
    """
    (ok, code). code is "" when ready, else why not:
      no_key  - CLAUDE_API_KEY isn't set (yet) on this server
      old_sdk - anthropic < 1.0 installed; run `pip install -r requirements.txt`
    """
    if (config.CLAUDE_API_KEY or "").strip() in _PLACEHOLDERS:
        return False, "no_key"
    if _sdk_major() < 1:
        return False, "old_sdk"
    return True, ""


def get_client():
    global _client
    if _client is None:
        with _lock:
            if _client is None:
                import anthropic
                _client = anthropic.Anthropic(
                    api_key=config.CLAUDE_API_KEY.strip(),
                    timeout=90.0,
                    max_retries=2,   # SDK already retries 429/5xx with backoff
                )
    return _client


def reset_client():
    """Test hook / key rotation: drop the cached client."""
    global _client
    with _lock:
        _client = None


def response_text(message):
    """Concatenated text blocks of a response (skips thinking blocks)."""
    return "".join(b.text for b in message.content if getattr(b, "type", "") == "text")


def usage_tokens(message):
    """(input_tokens, output_tokens) including cached input, for accounting."""
    u = getattr(message, "usage", None)
    if not u:
        return 0, 0
    inp = (getattr(u, "input_tokens", 0) or 0) \
        + (getattr(u, "cache_creation_input_tokens", 0) or 0) \
        + (getattr(u, "cache_read_input_tokens", 0) or 0)
    return inp, (getattr(u, "output_tokens", 0) or 0)


def _without_thinking(kwargs):
    return {k: v for k, v in kwargs.items() if k != "thinking"}


def _is_thinking_rejection(exc, kwargs):
    # Some models (e.g. Sonnet 5.5) reject thinking={"type": "disabled"}.
    # Everything else about the request is valid, so retry once without it.
    return "thinking" in kwargs and "thinking" in str(exc).lower()


def create(**kwargs):
    """messages.create with a one-shot retry if the model rejects `thinking`."""
    import anthropic
    client = get_client()
    try:
        return client.messages.create(**kwargs)
    except anthropic.BadRequestError as exc:
        if _is_thinking_rejection(exc, kwargs):
            return client.messages.create(**_without_thinking(kwargs))
        raise


def stream(**kwargs):
    """
    Generator over a streamed reply: yields ("text", chunk) as tokens arrive,
    then ("final", message) once, so callers can read usage / stop_reason.
    """
    import anthropic
    client = get_client()
    for attempt in (0, 1):
        try:
            with client.messages.stream(**kwargs) as s:
                for chunk in s.text_stream:
                    yield ("text", chunk)
                yield ("final", s.get_final_message())
            return
        except anthropic.BadRequestError as exc:
            if attempt == 0 and _is_thinking_rejection(exc, kwargs):
                kwargs = _without_thinking(kwargs)
                continue
            raise


def friendly_error(exc):
    """Short, user-safe description of an Anthropic failure (no internals)."""
    try:
        import anthropic
    except Exception:
        return "AI service is unavailable."
    if isinstance(exc, anthropic.RateLimitError):
        return "The AI service is busy right now. Please try again in a minute."
    if isinstance(exc, anthropic.AuthenticationError):
        return "The AI service key is invalid. Please contact the administrator."
    if isinstance(exc, anthropic.PermissionDeniedError):
        return "The AI service key doesn't have permission for this model."
    if isinstance(exc, anthropic.NotFoundError):
        return "The configured AI model isn't available."
    if isinstance(exc, anthropic.APITimeoutError):
        return "The AI service took too long to respond. Please try again."
    if isinstance(exc, anthropic.APIConnectionError):
        return "Couldn't reach the AI service. Please try again."
    if isinstance(exc, anthropic.APIStatusError):
        # 402-ish / "credit balance too low" arrives as a 400 with that text
        if "credit" in str(exc).lower():
            return "The AI service is out of credits. Please contact the administrator."
        return "The AI service returned an error. Please try again."
    return "Unexpected AI error."
