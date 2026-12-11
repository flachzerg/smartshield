"""Read local SmartShield settings without exposing provider credentials in logs."""

from dataclasses import dataclass, field
import os
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    """Configure one local demo server, its isolated action state and optional online provider."""

    model_dir: Path = BACKEND / "data" / "model-v1"
    state_file: Path = BACKEND / "state" / "actions.json"
    mock_llm: bool = True
    api_key: str = field(default="", repr=False)
    base_url: str = "https://api.deepseek.com"
    model: str = "deepseek-flash"

    @classmethod
    def from_environment(cls) -> "Settings":
        """Read the process configuration supplied by the launcher or uv's optional --env-file."""
        values = os.environ
        mock = str(values.get("MOCK_LLM", "true")).strip().lower()
        if mock not in {"true", "false"}:
            raise ValueError("MOCK_LLM must be true or false")
        return cls(model_dir=Path(values.get("SMARTSHIELD_MODEL_DIR") or cls.model_dir),
                   state_file=Path(values.get("SMARTSHIELD_STATE_FILE") or cls.state_file),
                   mock_llm=mock == "true", api_key=values.get("DEEPSEEK_API_KEY") or "",
                   base_url=values.get("DEEPSEEK_BASE_URL") or cls.base_url,
                   model=values.get("DEEPSEEK_MODEL") or cls.model)
