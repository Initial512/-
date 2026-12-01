"""AES-256-GCM JSON envelope. Keys stay outside PostgreSQL and image layers."""

import base64
import hashlib
import json
import os
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from app.auth import Fault
from app.private_files import read_regular_file


class ContentCorrupted(Fault):
    def __init__(self):
        super().__init__(503, "content_unavailable")


class ContentVault:
    def __init__(self, key_file=None):
        self.key = None
        if key_file:
            try:
                _, key = read_regular_file(key_file, 32)
                if len(key) != 32:
                    raise ValueError()
            except (OSError, ValueError):
                raise ValueError(
                    "content key file must be private and contain 32 bytes"
                ) from None
            self.key = key
        self.kid = hashlib.sha256(self.key).hexdigest()[:16] if self.key else None

    def seal_bytes(self, value, context):
        nonce = os.urandom(12)
        return nonce + AESGCM(self.key).encrypt(nonce, value, context.encode())

    def open_bytes(self, value, context):
        try:
            return AESGCM(self.key).decrypt(value[:12], value[12:], context.encode())
        except InvalidTag:
            raise ContentCorrupted() from None
        except Exception:
            raise Fault(503, "content_unavailable") from None

    def seal(self, value, context):
        if value is None or self.key is None:
            return value
        nonce = os.urandom(12)
        data = json.dumps(
            value, ensure_ascii=False, separators=(",", ":"), allow_nan=False
        ).encode()
        cipher = AESGCM(self.key).encrypt(nonce, data, context.encode())
        return {
            "_sealed": "aes256gcm-v1",
            "kid": self.kid,
            "nonce": base64.b64encode(nonce).decode(),
            "ciphertext": base64.b64encode(cipher).decode(),
        }

    def open(self, value, context):
        if value is None:
            return None
        if not isinstance(value, dict) or "_sealed" not in value:
            if self.key is not None:
                raise Fault(503, "unencrypted_content_blocked")
            return value  # M3-A compatibility in explicit non-encrypted mock setup.
        try:
            if (
                not self.key
                or value["kid"] != self.kid
                or value["_sealed"] != "aes256gcm-v1"
            ):
                raise ValueError()
            nonce = base64.b64decode(value["nonce"], validate=True)
            cipher = base64.b64decode(value["ciphertext"], validate=True)
            return json.loads(AESGCM(self.key).decrypt(nonce, cipher, context.encode()))
        except Exception:
            raise Fault(503, "content_unavailable") from None
