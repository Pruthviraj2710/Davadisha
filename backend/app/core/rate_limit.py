from __future__ import annotations

from collections import defaultdict, deque
import math
import threading
import time

from fastapi import HTTPException, Request, status

LOGIN_IP_MAX_ATTEMPTS = 30
LOGIN_IP_WINDOW_SECONDS = 300.0

LOGIN_FAILURE_MAX_ATTEMPTS = 8
LOGIN_FAILURE_WINDOW_SECONDS = 300.0

REGISTER_IP_MAX_ATTEMPTS = 10
REGISTER_IP_WINDOW_SECONDS = 600.0

OCR_UPLOAD_IP_MAX_ATTEMPTS = 15
OCR_UPLOAD_IP_WINDOW_SECONDS = 300.0

OCR_REMATCH_IP_MAX_ATTEMPTS = 40
OCR_REMATCH_IP_WINDOW_SECONDS = 300.0

MAX_TRACKED_KEYS = 2000

_lock = threading.Lock()
_login_ip_hits: dict[str, deque[float]] = defaultdict(deque)
_login_failures: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_register_ip_hits: dict[str, deque[float]] = defaultdict(deque)
_ocr_upload_ip_hits: dict[str, deque[float]] = defaultdict(deque)
_ocr_rematch_ip_hits: dict[str, deque[float]] = defaultdict(deque)


def get_client_ip(request: Request | None) -> str:
    """Return direct peer host IP without trusting spoofable forwarding headers."""
    if request is None or request.client is None or not request.client.host:
        return "unknown"
    return str(request.client.host)


def _prune_deque(bucket: deque[float], now: float, window_seconds: float) -> None:
    cutoff = now - window_seconds
    while bucket and bucket[0] <= cutoff:
        bucket.popleft()


def _prune_store_if_needed(store: dict[object, deque[float]], now: float, window_seconds: float) -> None:
    if len(store) <= MAX_TRACKED_KEYS:
        return
    empty_keys: list[object] = []
    for key, dq in list(store.items()):
        _prune_deque(dq, now, window_seconds)
        if not dq:
            empty_keys.append(key)
    for key in empty_keys:
        store.pop(key, None)


def _retry_after_seconds(bucket: deque[float], now: float, window_seconds: float) -> int:
    if not bucket:
        return max(1, math.ceil(window_seconds))
    remaining = max(1.0, window_seconds - (now - bucket[0]))
    return max(1, math.ceil(remaining))


def check_login_rate_limit(client_ip: str, normalized_email: str) -> None:
    """Throttle excessive login requests by IP and failed credential attempts by (IP, email)."""
    now = time.monotonic()
    with _lock:
        ip_bucket = _login_ip_hits[client_ip]
        _prune_deque(ip_bucket, now, LOGIN_IP_WINDOW_SECONDS)
        if len(ip_bucket) >= LOGIN_IP_MAX_ATTEMPTS:
            retry_after = _retry_after_seconds(ip_bucket, now, LOGIN_IP_WINDOW_SECONDS)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many authentication attempts. Please wait a few minutes and try again.",
                headers={"Retry-After": str(retry_after)},
            )

        fail_key = (client_ip, normalized_email)
        fail_bucket = _login_failures[fail_key]
        _prune_deque(fail_bucket, now, LOGIN_FAILURE_WINDOW_SECONDS)
        if len(fail_bucket) >= LOGIN_FAILURE_MAX_ATTEMPTS:
            retry_after = _retry_after_seconds(fail_bucket, now, LOGIN_FAILURE_WINDOW_SECONDS)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed sign-in attempts for this account. Please try again later.",
                headers={"Retry-After": str(retry_after)},
            )

        ip_bucket.append(now)
        _prune_store_if_needed(_login_ip_hits, now, LOGIN_IP_WINDOW_SECONDS)


def record_login_failure(client_ip: str, normalized_email: str) -> None:
    now = time.monotonic()
    with _lock:
        fail_bucket = _login_failures[(client_ip, normalized_email)]
        _prune_deque(fail_bucket, now, LOGIN_FAILURE_WINDOW_SECONDS)
        fail_bucket.append(now)
        _prune_store_if_needed(_login_failures, now, LOGIN_FAILURE_WINDOW_SECONDS)


def clear_login_failures(client_ip: str, normalized_email: str) -> None:
    with _lock:
        _login_failures.pop((client_ip, normalized_email), None)


def _check_and_record_ip_window(
    store: dict[str, deque[float]],
    client_ip: str,
    max_attempts: int,
    window_seconds: float,
    detail: str,
) -> None:
    now = time.monotonic()
    with _lock:
        bucket = store[client_ip]
        _prune_deque(bucket, now, window_seconds)
        if len(bucket) >= max_attempts:
            retry_after = _retry_after_seconds(bucket, now, window_seconds)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=detail,
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)
        _prune_store_if_needed(store, now, window_seconds)


def check_and_record_register_rate_limit(client_ip: str) -> None:
    """Throttle rapid registration attempts from the same IP address."""
    _check_and_record_ip_window(
        _register_ip_hits,
        client_ip,
        REGISTER_IP_MAX_ATTEMPTS,
        REGISTER_IP_WINDOW_SECONDS,
        "Too many account registration attempts. Please try again later.",
    )


def check_and_record_ocr_upload_rate_limit(client_ip: str) -> None:
    """Throttle CPU/RAM-intensive prescription OCR uploads from the same IP address."""
    _check_and_record_ip_window(
        _ocr_upload_ip_hits,
        client_ip,
        OCR_UPLOAD_IP_MAX_ATTEMPTS,
        OCR_UPLOAD_IP_WINDOW_SECONDS,
        "Too many prescription upload requests. Please wait a few minutes and try again.",
    )


def check_and_record_ocr_rematch_rate_limit(client_ip: str) -> None:
    """Throttle rapid manual prescription re-matching bursts from the same IP address."""
    _check_and_record_ip_window(
        _ocr_rematch_ip_hits,
        client_ip,
        OCR_REMATCH_IP_MAX_ATTEMPTS,
        OCR_REMATCH_IP_WINDOW_SECONDS,
        "Too many prescription match requests. Please wait a moment and try again.",
    )


def reset_rate_limits() -> None:
    """Reset in-memory rate limit buckets (intended strictly for isolated tests)."""
    with _lock:
        _login_ip_hits.clear()
        _login_failures.clear()
        _register_ip_hits.clear()
        _ocr_upload_ip_hits.clear()
        _ocr_rematch_ip_hits.clear()
