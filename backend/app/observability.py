"""Structured logging setup for API and Worker release entrypoints."""

import json
import logging


def log_recognition_timing(logger, phase, request_id, **fields):
    logger.info(
        json.dumps(
            {
                "event": "recognition.timing",
                "phase": phase,
                "request_id": request_id,
                **fields,
            }
        )
    )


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
