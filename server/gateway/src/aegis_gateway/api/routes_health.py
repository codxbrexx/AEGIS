"""design.md §4.1 (T-2.32) — GET /healthz (liveness, gateway only) and GET /readyz (readiness:
model server reachable, or a loaded replay store)."""

from __future__ import annotations

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from ..config import Settings
from ..replay.store import ReplayStore
from .deps import get_replay_store, get_settings

router = APIRouter()


@router.get("/healthz")
def healthz() -> dict:
    return {"status": "ok"}


async def _model_reachable(settings: Settings) -> bool:
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            response = await client.get(f"{settings.model_url}/models")
            return response.status_code < 500
    except httpx.HTTPError:
        return False


@router.get("/readyz")
async def readyz(
    settings: Settings = Depends(get_settings),
    replay_store: ReplayStore = Depends(get_replay_store),
) -> JSONResponse:
    if settings.mode == "replay":
        ready = replay_store.is_loaded()
    else:
        ready = await _model_reachable(settings)
    # `mode` is additive (phase_ui_panel.md §5.5): the status code and `status` field are
    # unchanged, so existing probes keep working. The panel header uses it to say "Replay mode"
    # out loud, so a recorded run is never mistaken for a live one (NFR-15). The raw value is
    # returned (live | record | replay); the client decides how to label `record`.
    return JSONResponse(
        status_code=200 if ready else 503,
        content={"status": "ok" if ready else "not ready", "mode": settings.mode},
    )
