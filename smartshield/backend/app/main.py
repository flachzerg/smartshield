"""Serve the local SmartShield analyst workbench and its versioned risk APIs."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import json
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import schemas
from .config import BACKEND, Settings
from .request_validation import DecimalRoute, validation_error_response
from .services.investigation_chat import stream_chat
from .services.copilot import stream_report
from .services.scenarios import presets, simulate
from .services.workbench import Workbench


def get_store(request: Request) -> Workbench:
    """Retrieve the immutable model release and the process-local disposition store."""
    return request.app.state.workbench


Store = Annotated[Workbench, Depends(get_store)]


def require_visible(store: Workbench, account_id: str) -> None:
    """Return the same HTTP error for an unknown account and a training-only account."""
    if account_id not in store.accounts.index or store.accounts.at[account_id, "split"] not in {"VAL", "TEST"}:
        raise HTTPException(404, "排查队列中没有此账户")


def scenario_result(store: Workbench, account_id: str, rows: list[schemas.SimTransaction]) -> dict:
    """Run the ephemeral scenario and surface domain validation failures to the caller."""
    require_visible(store, account_id)
    try:
        return simulate(store, account_id, [row.model_dump() for row in rows])
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def sse_frame(payload: dict[str, str | bool]) -> str:
    """Encode a UTF-8 SSE event with embedded newlines protected by JSON encoding."""
    return "data: " + json.dumps(payload, ensure_ascii=False) + "\n\n"


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build an application with one preloaded model and an optional same-origin frontend."""
    config = settings if settings is not None else Settings.from_environment()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        """Load all local release data once before accepting HTTP requests."""
        app.state.workbench = await run_in_threadpool(Workbench, config.model_dir, config.state_file)
        yield

    api = FastAPI(title="SmartShield", version="1.0", lifespan=lifespan)
    api.add_exception_handler(RequestValidationError, validation_error_response)
    prefix = "/api/v1"
    scenario_routes = APIRouter(prefix=prefix, route_class=DecimalRoute)

    @api.get(prefix + "/health")
    def health() -> dict[str, str | bool]:
        """Report application readiness and disclose the selected report generation mode."""
        return {"status": "ok", "mockLlm": config.mock_llm}

    @api.get(prefix + "/dashboard/roi", response_model=schemas.Roi)
    def roi(store: Store, threshold: Annotated[float, Query(ge=0.1, le=0.9)] = 0.65,
            unit_cost: Annotated[float, Query(ge=0, allow_inf_nan=False)] = 200) -> dict:
        """Compute historical interception and review costs solely on the labeled holdout."""
        try:
            return store.roi(threshold, unit_cost)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @api.get(prefix + "/cases", response_model=schemas.Cases)
    def cases(store: Store) -> dict:
        """Locate the contrasting true-positive and true-negative demonstration accounts."""
        return store.cases()

    @api.get(prefix + "/accounts", response_model=schemas.AccountPage)
    def accounts(store: Store, split: Literal["val", "test", "VAL", "TEST"] | None = None,
                 risk_level: schemas.RiskLevel | None = None, action_status: schemas.ActionStatus | None = None,
                 q: Annotated[str, Query(max_length=128)] = "", page: Annotated[int, Query(ge=1)] = 1,
                 page_size: Annotated[int, Query(ge=1, le=100)] = 20) -> dict:
        """Filter and paginate the score-ordered review universe."""
        return store.queue(split.upper() if split else None, risk_level, action_status, q, page, page_size)

    @api.get(prefix + "/accounts/{account_id}", response_model=schemas.Detail, response_model_exclude_none=True)
    def account(account_id: str, store: Store) -> dict:
        """Load the selected profile, signed SHAP contributions, cash graph and ledger."""
        require_visible(store, account_id)
        return store.detail(account_id)

    @api.get(prefix + "/network/showcase", response_model=schemas.ShowcaseNetwork)
    def showcase_network(store: Store) -> dict:
        """Return an automatically selected real multi-account subgraph mixing high, medium and low risk."""
        return store.showcase_network

    @api.patch(prefix + "/accounts/{account_id}/action", response_model=schemas.ActionResult)
    def action(account_id: str, body: schemas.ActionRequest, store: Store) -> dict:
        """Persist the analyst's confirmed local disposition."""
        require_visible(store, account_id)
        return store.action(account_id, body.status)

    @api.get(prefix + "/sandbox/presets", response_model=schemas.SandboxPresets)
    def sandbox_presets(account_id: str, store: Store) -> dict:
        """Return executable next-day scenarios for a visible low-risk baseline."""
        require_visible(store, account_id)
        try:
            return presets(store, account_id)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @api.post(prefix + "/demo/reset-actions")
    def reset_actions(store: Store) -> dict[str, int]:
        """Restore local analyst decisions to pending."""
        return store.reset_actions()

    @scenario_routes.post("/sandbox/simulate", response_model=schemas.Simulation, response_model_exclude_none=True)
    def sandbox(body: schemas.ScenarioRequest, store: Store) -> dict:
        """Append next-day transfers in memory and compute a fresh model explanation."""
        return scenario_result(store, body.zhdh, body.transactions)

    @scenario_routes.post("/copilot/analyze", response_class=StreamingResponse)
    async def analyze(body: schemas.ReportRequest, store: Store, request: Request) -> StreamingResponse:
        """Stream a report using only evidence reconstructed on the server."""
        return await investigation_response(body, store, request)

    @scenario_routes.post("/investigation/chat", response_class=StreamingResponse)
    async def chat(body: schemas.ChatRequest, store: Store, request: Request) -> StreamingResponse:
        """Stream an analyst conversation with optional report-tool execution."""
        return await investigation_response(body, store, request)

    async def investigation_response(body: schemas.ReportRequest, store: Store, request: Request) -> StreamingResponse:
        """Rebuild authorized evidence and translate provider events into the public SSE contract."""
        require_visible(store, body.zhdh)
        if not config.mock_llm and not config.api_key:
            raise HTTPException(503, "在线研判缺少 DEEPSEEK_API_KEY，可切换离线演示模式")
        transport_errors: tuple[type[Exception], ...] = (TimeoutError, ConnectionError)
        if not config.mock_llm:
            try:
                from openai import APIError
            except ModuleNotFoundError as exc:
                if exc.name != "openai":
                    raise
                raise HTTPException(503, "在线研判需要安装 online 依赖组") from exc
            transport_errors += (APIError,)
        if body.transactions is None:
            detail = await run_in_threadpool(store.detail, body.zhdh)
        else:
            outcome = await run_in_threadpool(scenario_result, store, body.zhdh, body.transactions)
            detail = outcome["detail"]

        async def events() -> AsyncIterator[str]:
            """Transmit complete typed events and release upstream resources on disconnect."""
            chunks = (stream_chat(detail, body, config) if isinstance(body, schemas.ChatRequest) else
                      stream_report(detail, config.mock_llm, config.api_key, config.base_url, config.model))
            try:
                async for fragment in chunks:
                    if await request.is_disconnected():
                        return
                    yield sse_frame(fragment if isinstance(fragment, dict) else {"delta": fragment})
            except transport_errors:
                yield sse_frame({"error": "研判服务连接失败，请检查服务配置后重试"})
                return
            except ValueError as exc:
                yield sse_frame({"error": str(exc)})
                return
            finally:
                await chunks.aclose()
            yield sse_frame({"done": True})

        return StreamingResponse(events(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    api.include_router(scenario_routes)
    frontend = BACKEND.parent / "frontend" / "dist"
    if (frontend / "index.html").is_file():
        api.mount("/", StaticFiles(directory=frontend, html=True), name="workbench")
    return api


app = create_app()
