from __future__ import annotations


class ServiceError(Exception):
    """An error safe to show to callers: fixed code, plain message, HTTP status."""

    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
