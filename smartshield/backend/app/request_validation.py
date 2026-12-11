"""Preserve JSON numbers through request validation and return serializable client errors."""

from collections.abc import Awaitable, Callable
from decimal import Decimal, InvalidOperation
import json

from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.routing import APIRoute


class DecimalRequest(Request):
    """Read JSON fractions exactly while retaining the standard integer and JSON syntax checks."""

    async def json(self) -> object:
        """Decode decimal tokens once, before the request model or binary floats can round them."""
        try:
            return json.loads(await self.body(), parse_float=Decimal)
        except InvalidOperation as exc:
            raise HTTPException(422, "JSON 数字超出可表示范围。") from exc


class DecimalRoute(APIRoute):
    """Use decimal-preserving JSON for endpoints that accept transaction amounts."""

    def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
        """Delegate normal request validation, dependencies and response handling to FastAPI."""
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            """Pass an exact JSON reader to the framework on the original ASGI connection."""
            return await handler(DecimalRequest(request.scope, request.receive))

        return handle


async def validation_error_response(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Report field locations and messages without serializing rejected raw inputs such as infinity."""
    errors = [{key: error[key] for key in ("loc", "type", "msg")} for error in exc.errors()]
    return JSONResponse({"detail": errors}, status_code=422)
