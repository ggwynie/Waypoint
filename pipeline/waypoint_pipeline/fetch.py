"""Polite, SSRF-safe fetching (AGENTS.md § 12.9). Static HTML only: no JavaScript, forms or logins, and CAPTCHAs are never bypassed."""

from __future__ import annotations

import ipaddress
import re
import socket
import time
import urllib.robotparser
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlparse

import httpx

USER_AGENT = "WaypointBot/1.0"
MAX_BYTES = 2 * 1024 * 1024
TIMEOUT = 15.0
MAX_REDIRECTS = 3
DELAY_PER_HOST = 2.0
# A challenge page blocks the crawler; a normal page that only loads a bot script or embeds a CAPTCHA widget does not.
CHALLENGE_MARKERS = ("cf-challenge", "cf_chl_", "challenge-platform", "captcha-container", "verify you are human", "checking your browser")
WIDGET_MARKERS = ("g-recaptcha", "h-captcha", "cf-turnstile")
CAPTCHA_MARKERS = CHALLENGE_MARKERS + WIDGET_MARKERS
MIN_VISIBLE_TEXT = 500


class FetchError(Exception):
    """Temporary: HTTP error or timeout. Counts toward consecutive_failures."""


class Blocked(Exception):
    """Permanent: robots.txt disallows, a CAPTCHA, or repeated 403. The source is marked blocked and never retried."""


class NotAllowed(Exception):
    """The URL leaves allowed_hosts or resolves to a private address. Never fetched."""


def visible_text_length(html: str) -> int:
    text = re.sub(r"(?is)<(script|style|noscript)\b.*?</\1>", " ", html)
    return len(" ".join(re.sub(r"<[^>]+>", " ", text).split()))


def is_challenge(html: str) -> bool:
    """Cloudflare injects its challenge script into normal pages too; a real challenge page is also nearly empty."""
    low = html.lower()
    return any(m in low for m in CAPTCHA_MARKERS) and visible_text_length(html) < MIN_VISIBLE_TEXT


@dataclass
class Page:
    url: str
    status: int
    html: str


@dataclass
class Fetcher:
    allowed_hosts: frozenset[str]
    client: httpx.Client = field(
        default_factory=lambda: httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT, follow_redirects=False)
    )
    resolver: object = socket.getaddrinfo
    sleep: object = time.sleep
    _last: dict[str, float] = field(default_factory=dict)
    _robots: dict[str, urllib.robotparser.RobotFileParser] = field(default_factory=dict)
    forbidden_in_a_row: int = 0

    def check_url(self, url: str) -> str:
        p = urlparse(url)
        host = (p.hostname or "").lower()
        if p.scheme not in ("http", "https") or host not in self.allowed_hosts:
            raise NotAllowed(f"host not allowed: {host or url[:40]}")
        try:
            infos = self.resolver(host, p.port or (443 if p.scheme == "https" else 80))  # type: ignore[operator]
        except OSError as e:
            raise FetchError(f"dns failure for {host}") from e
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_reserved
                or ip.is_multicast
                or ip.is_unspecified
                or str(ip) == "169.254.169.254"
            ):
                raise NotAllowed(f"{host} resolves to a non-public address")
        return host

    def _wait(self, host: str) -> None:
        last = self._last.get(host)
        if last is not None:
            gap = time.monotonic() - last
            if gap < DELAY_PER_HOST:
                self.sleep(DELAY_PER_HOST - gap)  # type: ignore[operator]
        self._last[host] = time.monotonic()

    def _get(self, url: str) -> httpx.Response:
        """GET with manual redirects, each hop re-checked against allowed_hosts and the IP rules."""
        for _ in range(MAX_REDIRECTS + 1):
            host = self.check_url(url)
            self._wait(host)
            try:
                with self.client.stream("GET", url) as r:
                    if r.is_redirect:
                        url = urljoin(url, r.headers.get("location", ""))
                        continue
                    body = b""
                    for chunk in r.iter_bytes():
                        body += chunk
                        if len(body) > MAX_BYTES:
                            raise FetchError(f"page over 2 MB: {url}")
                    r._content = body  # keep the capped body without reading the rest
                    return r
            except httpx.HTTPError as e:
                raise FetchError(f"{type(e).__name__} on {urlparse(url).hostname}") from e
        raise FetchError("too many redirects")

    def robots_allows(self, url: str) -> bool:
        p = urlparse(url)
        host = (p.hostname or "").lower()
        if host not in self._robots:
            parser = urllib.robotparser.RobotFileParser()
            try:
                r = self._get(f"{p.scheme}://{host}/robots.txt")
                parser.parse(r.text.splitlines() if r.status_code == 200 else [])
            except FetchError:
                parser.parse([])
            self._robots[host] = parser
        return self._robots[host].can_fetch(USER_AGENT, url)

    def page(self, url: str) -> Page:
        if not self.robots_allows(url):
            raise Blocked(f"robots.txt disallows {urlparse(url).path or '/'}")
        r = self._get(url)
        if r.status_code == 403:
            self.forbidden_in_a_row += 1
            if self.forbidden_in_a_row >= 3:
                raise Blocked("403 three times in a row")
            raise FetchError("403")
        self.forbidden_in_a_row = 0
        if r.status_code >= 400:
            raise FetchError(f"HTTP {r.status_code}")
        ctype = r.headers.get("content-type", "")
        if "text/html" not in ctype:
            raise FetchError(f"not html: {ctype[:30]}")
        html = r.text
        if is_challenge(html):
            raise Blocked("CAPTCHA or bot challenge on the page")
        return Page(url=str(r.url), status=r.status_code, html=html)
