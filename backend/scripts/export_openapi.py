"""Generate deterministically without connecting to a database or provider."""

import json
from pathlib import Path
from app.config import Settings
from app.main import create_app

app = create_app(
    Settings(
        mock_access_token="synthetic-openapi-generation-only",
        auth_pepper="synthetic-openapi-pepper-generation-only",
    )
)
Path("openapi.json").write_text(
    json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n"
)
