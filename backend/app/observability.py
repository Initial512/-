"""Structured logging setup for API and Worker release entrypoints."""

import logging


def configure_logging():
    """Ensure qingshi.* structured INFO events emit to stderr by default."""
    root = logging.getLogger("qingshi")
    if root.level == logging.NOTSET or root.level > logging.INFO:
        root.setLevel(logging.INFO)
    if not any(getattr(h, "_qingshi_stream", False) for h in root.handlers):
        handler = logging.StreamHandler()
        handler.setLevel(logging.INFO)
        handler.setFormatter(logging.Formatter("%(message)s"))
        handler._qingshi_stream = True
        root.addHandler(handler)
