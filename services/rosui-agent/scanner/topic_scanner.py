"""Parsers and optional CLI scan for ROS 2 topics (M3 / protocol 3).

The pure parsing helpers work on captured CLI text so tests never need a ROS
installation.  ``scan_topics`` shells out to ``ros2`` only when available and
always uses a short timeout; it never writes files or subscribes to topics.
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
import time
from typing import Any

from ..security import canonical_path
from .types import QoS, TopicEndpoint, TopicInfo

LOGGER = logging.getLogger(__name__)
_TIMEOUT_SECONDS = 5
_SCAN_BUDGET_SECONDS = 10
_MAX_TOPICS = 64
_MAX_OUTPUT_BYTES = 1024 * 1024


def parse_topic_list(text: str) -> dict[str, str]:
    """Parse ``ros2 topic list -t`` into ``{name: messageType}``.

    Lines without a ``[type]`` suffix are ignored; malformed bracketed lines
    are skipped with a warning-level log (no exception).
    """
    topics: dict[str, str] = {}
    result: dict[str, Any] = {"topics": topics, "topicInfo": {}}
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.endswith("]") and "[" in line:
            name, _, rest = line.partition("[")
            message_type = rest.strip()[:-1].strip()
            if name.strip() and message_type:
                topics[name.strip()] = message_type
                info = {"messageType": message_type}
                result["topicInfo"][name.strip()] = info
            else:
                LOGGER.warning("skipping malformed topic list line: %s", line)
        elif line.startswith("/") and " " not in line:
            # ``ros2 topic list`` without ``-t``: no type available.
            continue
    return result


def parse_topic_info_text(text: str) -> dict[str, Any]:
    """Parse one ``ros2 topic info --verbose`` output block.

    Returns counts, endpoints and both publisher/subscriber QoS dicts.  The
   解析器是容错的：未知 QoS 值原样保留，缺失字段留空。
    """
    info: dict[str, Any] = {
        "publishers": 0,
        "subscribers": 0,
        "endpoints": {"publishers": [], "subscribers": []},
        "publisherQos": [],
        "subscriberQos": [],
        "publishersQos": [],
        "subscribersQos": [],
    }
    current: str | None = None
    endpoint: dict[str, str] = {}
    endpoint_kind: str | None = None
    qos: dict[str, Any] = {}
    inline_depth: int | None = None
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith("Type:"):
            info["messageType"] = line.split(":", 1)[1].strip()
            continue
        if line.lower() == "qos:":
            continue
        match = re.match(r"^(Publisher|Subscriber) count:\s*(\d+)", line)
        if match:
            key = match.group(1).lower() + "s"
            info[key] = int(match.group(2))
            continue
        if line.startswith("Publisher") and "count:" not in line:
            current = "publishers"
            _flush_qos(qos, endpoint_kind, info)
            qos = {}
            inline_depth = None
            continue
        if line.startswith("Subscriber") and "count:" not in line:
            current = "subscribers"
            _flush_qos(qos, endpoint_kind, info)
            qos = {}
            inline_depth = None
            continue
        node = re.match(r"^Node name:\s*(.+)$", line)
        if node:
            endpoint = {"node": node.group(1).strip(), "namespace": "/", "gid": ""}
            if current:
                endpoint["kind"] = current
            continue
        if re.match(r"^namespace:\s*", line, re.I):
            if endpoint:
                endpoint["namespace"] = line.split(":", 1)[1].strip() or "/"
            continue
        if re.match(r"^gid:\s*", line, re.I):
            if endpoint:
                endpoint["gid"] = line.split(":", 1)[1].strip()
                endpoint_kind = endpoint.get("kind", endpoint_kind)
                _flush_endpoint(endpoint, info)
                qos = {}
                inline_depth = None
                endpoint = {}
            continue
        qos_match = re.match(r"^(Reliability|Durability|History|Depth):\s*(.+)$", line, re.I)
        if qos_match:
            key = qos_match.group(1).lower()
            value = qos_match.group(2).strip()
            if key == "depth":
                try:
                    qos[key] = int(value)
                except ValueError:
                    qos[key] = _normalise_qos_value(value)
            elif key == "history":
                main_value, paren_value = _split_inline(value)
                qos[key] = _normalise_qos_value(main_value)
                if paren_value:
                    inline_depth = _parse_depth(paren_value)
            else:
                qos[key] = _normalise_qos_value(value.split()[0])
            continue
    _flush_endpoint(endpoint, info)
    if inline_depth is not None and "depth" not in qos:
        qos["depth"] = inline_depth
    _flush_qos(qos, endpoint_kind, info)
    return info


def _normalise_qos_value(value: str) -> str:
    """Normalise enumerated QoS values to protocol-3 lowercase tokens."""
    token = value.strip().split()[0] if value.strip() else ""
    lowered = token.lower()
    aliases = {
        "besteffort": "best_effort",
        "best_effort": "best_effort",
        "reliable": "reliable",
        "volatile": "volatile",
        "transientlocal": "transient_local",
        "transient_local": "transient_local",
        "keeplast": "keep_last",
        "keep_last": "keep_last",
        "keepall": "keep_all",
        "keep_all": "keep_all",
    }
    return aliases.get(lowered, lowered)


def _split_inline(value: str) -> tuple[str, str]:
    match = re.match(r"^(?P<main>[^(]+?)\s*\((?P<inline>[^)]*)\)", value)
    if match:
        return match.group("main").strip(), match.group("inline").strip()
    return value.strip(), ""


def _parse_depth(value: str) -> int | None:
    match = re.search(r"depth\s*[:=]?\s*(\d+)", value, re.I)
    return int(match.group(1)) if match else None


def _flush_qos(qos: dict[str, Any], endpoint_kind: str | None, info: dict[str, Any]) -> None:
    if qos and endpoint_kind:
        info[endpoint_kind + "Qos"].append(_as_qos(qos))


def _as_qos(data: dict[str, Any]) -> QoS:
    return QoS(
        reliability=_normalise_qos_value(str(data.get("reliability", ""))),
        durability=_normalise_qos_value(str(data.get("durability", ""))),
        history=_normalise_qos_value(str(data.get("history", ""))),
        depth=data.get("depth", 0) if isinstance(data.get("depth"), int) else 0,
    )


def _flush_endpoint(endpoint: dict[str, str], info: dict[str, Any]) -> None:
    kind = endpoint.pop("kind", None)
    if kind and endpoint.get("node"):
        info["endpoints"][kind].append(
            TopicEndpoint(
                node=endpoint["node"],
                namespace=endpoint.get("namespace", "/"),
                gid=endpoint.get("gid", ""),
            ).to_json()
        )


def qos_compatibility(pub: QoS, sub: QoS) -> tuple[bool, list[str]]:
    """Compare the frozen QoS tuple; return ``(compatible, warnings)``."""
    warnings: list[str] = []
    if pub.reliability and sub.reliability and pub.reliability != sub.reliability:
        warnings.append(
            f"pub/sub QoS 不兼容：reliability={pub.reliability} 与 {sub.reliability} 不匹配；仅展示警告，不改写数据"
        )
    if pub.durability and sub.durability and pub.durability != sub.durability:
        warnings.append(
            f"pub/sub QoS 不兼容：durability={pub.durability} 与 {sub.durability} 不匹配；仅展示警告，不改写数据"
        )
    if pub.history and sub.history and pub.history != sub.history:
        warnings.append(
            f"pub/sub QoS 不兼容：history={pub.history} 与 {sub.history} 不匹配；仅展示警告，不改写数据"
        )
    if pub.depth and sub.depth and pub.depth != sub.depth:
        warnings.append(
            f"pub/sub QoS 不兼容：depth={pub.depth} 与 {sub.depth} 不匹配；仅展示警告，不改写数据"
        )
    return (not warnings), warnings


def scan_topics(
    root: str,
    topics: list[str] | None = None,
    *,
    budget_seconds: float | None = None,
    clock: Any = time.monotonic,
) -> dict[str, Any]:
    """Return protocol-3 topic scan data; CLI is optional and never fatal.

    The whole scan (listing plus per-topic ``ros2 topic info`` calls) is
    bounded by *budget_seconds* (default ``_SCAN_BUDGET_SECONDS``).  Each
    subprocess timeout is capped by the remaining budget so 64 slow topics
    cannot serialise into minutes.  When the budget is exhausted, collected
    topics are returned with a warning instead of starting more work.
    """
    root = canonical_path(root)
    budget = _SCAN_BUDGET_SECONDS if budget_seconds is None else budget_seconds
    deadline = clock() + budget

    def remaining() -> float:
        return max(0.0, deadline - clock())
    warnings: list[str] = []
    source = "unavailable"
    result: dict[str, Any] = {
        "source": source,
        "topics": [],
        "warnings": warnings,
    }
    def capped_output(proc: subprocess.CompletedProcess[str]) -> str:
        """Return CLI stdout capped to 1MB, warning on truncation."""
        stdout = proc.stdout or ""
        encoded = stdout.encode("utf-8", errors="replace")
        if len(encoded) > _MAX_OUTPUT_BYTES:
            warnings.append(
                f"CLI stdout exceeds 1MB for {proc.args[-1]}; output truncated"
            )
            # Cut on a character boundary so decoding never raises.
            return encoded[:_MAX_OUTPUT_BYTES].decode("utf-8", errors="ignore")
        return stdout

    def capped_stderr(proc: subprocess.CompletedProcess[str]) -> str:
        stderr = proc.stderr or ""
        encoded = stderr.encode("utf-8", errors="replace")
        if len(encoded) > _MAX_OUTPUT_BYTES:
            warnings.append(
                f"CLI stderr exceeds 1MB for {proc.args[-1]}; output truncated"
            )
            return encoded[:_MAX_OUTPUT_BYTES].decode("utf-8", errors="ignore")
        return stderr

    ros2 = shutil.which("ros2")
    if not ros2:
        warnings.append("ros2 not found on PATH; topic data unavailable")
        return result
    try:
        list_timeout = min(_TIMEOUT_SECONDS, remaining())
        if list_timeout <= 0:
            warnings.append("scan budget exhausted after 0 topics")
            return result
        listing = subprocess.run(
            [ros2, "topic", "list", "-t"],
            timeout=list_timeout,
            capture_output=True,
            text=True,
            check=False,
        )
        if listing.returncode != 0:
            raise RuntimeError(f"ros2 topic list exited {listing.returncode}")
        listing_stdout = capped_output(listing)
        if len(listing_stdout.encode("utf-8")) > _MAX_OUTPUT_BYTES:
            warnings.append("topic list output truncated at 1MB; topics may be incomplete")
        parsed_list = parse_topic_list(listing_stdout)
        names = parsed_list["topics"]
        if len(names) > _MAX_TOPICS:
            warnings.append(
                f"topic list has {len(names)} topics; capped at {_MAX_TOPICS}"
            )
            names = dict(list(names.items())[:_MAX_TOPICS])
            parsed_list["topics"] = names
            parsed_list["topicInfo"] = {
                key: value
                for key, value in parsed_list["topicInfo"].items()
                if key in names
            }
    except (OSError, subprocess.SubprocessError, RuntimeError, UnicodeError) as exc:
        warnings.append(f"ros2 topic list failed: {type(exc).__name__}")
        raw = locals().get("listing")
        if raw is not None and getattr(raw, "stdout", ""):
            warnings.append("raw output: " + str(raw.stdout)[:500])
        return result

    result["source"] = "ros2-cli"
    requested = list(topics) if topics else list(names)
    if len(requested) > _MAX_TOPICS:
        warnings.append(
            f"requested {len(requested)} topics; capped at {_MAX_TOPICS}"
        )
        requested = requested[:_MAX_TOPICS]
    resolved: list[str] = []
    for name in requested:
        if name not in names:
            warnings.append(f"requested topic not found: {name}")
            continue
        resolved.append(name)
    for index, name in enumerate(resolved):
        topic_timeout = min(_TIMEOUT_SECONDS, remaining())
        if topic_timeout <= 0:
            warnings.append(f"scan budget exhausted after {index} topics")
            break
        try:
            proc = subprocess.run(
                [ros2, "topic", "info", "--verbose", name],
                timeout=topic_timeout,
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0:
                stderr = capped_stderr(proc)[:500]
                detail = f": {stderr}" if stderr else ""
                raise RuntimeError(f"ros2 topic info exited {proc.returncode}{detail}")
            info = dict(parsed_list["topicInfo"].get(name, {}))
            info.update(parse_topic_info_text(capped_output(proc)))
        except (OSError, subprocess.SubprocessError, RuntimeError, UnicodeError) as exc:
            warnings.append(f"ros2 topic info failed for {name}: {type(exc).__name__}")
            # 失败时不产出空 QoS 的伪 topic。
            continue
        topic_warnings: list[str] = []
        pub_qos = info.get("publisherQos") or info.get("publishersQos") or []
        sub_qos = info.get("subscriberQos") or info.get("subscribersQos") or []
        pub_q = pub_qos[0] if pub_qos else QoS()
        sub_q = sub_qos[0] if sub_qos else QoS()
        compatible, compat_warnings = qos_compatibility(pub_q, sub_q)
        topic_warnings.extend(compat_warnings)
        for label, qos in (("publisher", pub_q), ("subscriber", sub_q)):
            if qos.known() and qos.reliability and qos.durability and qos.history:
                continue
            if qos.known():
                topic_warnings.append(f"{label} QoS 信息不完整，仅展示已解析字段")
        qos = sub_q if sub_q.known() else pub_q
        result["topics"].append(
            TopicInfo(
                name=name,
                messageType=info.get("messageType", names.get(name, "")),
                publishers=[
                    TopicEndpoint(**endpoint) for endpoint in info.get("endpoints", {}).get("publishers", [])
                ],
                subscribers=[
                    TopicEndpoint(**endpoint) for endpoint in info.get("endpoints", {}).get("subscribers", [])
                ],
                qos=qos,
                compatible=compatible,
                warnings=topic_warnings,
                publisherCount=info.get("publishers", 0),
                subscriberCount=info.get("subscribers", 0),
                publisherQos=pub_qos,
                subscriberQos=sub_qos,
            ).to_json()
        )
    # Keep only wire DTOs (TopicInfo.to_json already applied above).
    return result
