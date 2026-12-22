import asyncio
import json
import logging
import struct
from collections import OrderedDict
from dataclasses import dataclass

from aiohttp import WSMessage, WSMsgType, web

logger = logging.getLogger(__name__)

MAX_IMAGE_BYTES = 128 * 1024 * 1024
MAX_CACHE_BYTES = 64 * 1024 * 1024
MAX_CACHE_IDS = 100
MAX_HEADER_BYTES = 16 * 1024
SEND_TIMEOUT_SECONDS = 10


@dataclass(frozen=True)
class ImageUpdate:
    message: str | bytes
    size: int


class TeleportRelay:
    def __init__(
        self, cache_bytes: int = MAX_CACHE_BYTES, cache_ids: int = MAX_CACHE_IDS
    ):
        self.hosts: set[web.WebSocketResponse] = set()
        self.host_ids: dict[web.WebSocketResponse, set[str]] = {}
        self.clients: dict[web.WebSocketResponse, tuple[str, str]] = {}
        self.cache: OrderedDict[str, ImageUpdate] = OrderedDict()
        self.cache_size = 0
        self.cache_bytes = cache_bytes
        self.cache_ids = cache_ids
        self.lock = asyncio.Lock()

    async def send(self, socket: web.WebSocketResponse, message: str | bytes) -> bool:
        try:
            if isinstance(message, str):
                await asyncio.wait_for(socket.send_str(message), SEND_TIMEOUT_SECONDS)
            else:
                await asyncio.wait_for(socket.send_bytes(message), SEND_TIMEOUT_SECONDS)
            return True
        except (ConnectionError, RuntimeError, asyncio.TimeoutError):
            logger.warning("Failed to send Teleport WebSocket message", exc_info=True)
            await socket.close()
            return False

    async def notify_hosts(self):
        message = json.dumps(
            {
                "type": "clients",
                "clients": [
                    {"clientId": client_id, "teleportId": teleport_id}
                    for client_id, teleport_id in self.clients.values()
                ],
            }
        )
        await asyncio.gather(*(self.send(host, message) for host in tuple(self.hosts)))

    def active_ids(self) -> list[str]:
        return sorted(set().union(*self.host_ids.values()))

    async def notify_ids(self):
        message = json.dumps({"type": "ids", "ids": self.active_ids()})
        await asyncio.gather(
            *(self.send(socket, message) for socket in tuple(self.clients))
        )

    def cache_update(self, teleport_id: str, update: ImageUpdate):
        old = self.cache.pop(teleport_id, None)
        if old is not None:
            self.cache_size -= old.size
        if update.size > self.cache_bytes or self.cache_ids <= 0:
            return
        self.cache[teleport_id] = update
        self.cache_size += update.size
        while len(self.cache) > self.cache_ids or self.cache_size > self.cache_bytes:
            _, evicted = self.cache.popitem(last=False)
            self.cache_size -= evicted.size

    async def publish(self, teleport_id: str, update: ImageUpdate):
        async with self.lock:
            self.cache_update(teleport_id, update)
            await asyncio.gather(
                *(
                    self.send(socket, update.message)
                    for socket, (_, client_id) in tuple(self.clients.items())
                    if client_id == teleport_id
                )
            )

    async def host(self, request: web.Request) -> web.WebSocketResponse:
        socket = web.WebSocketResponse(
            heartbeat=30, max_msg_size=MAX_IMAGE_BYTES + MAX_HEADER_BYTES + 5
        )
        await socket.prepare(request)
        async with self.lock:
            self.hosts.add(socket)
            await self.notify_hosts()
        try:
            async for message in socket:
                try:
                    if message.type == WSMsgType.TEXT:
                        try:
                            data = json.loads(message.data)
                        except json.JSONDecodeError as exc:
                            raise ValueError("Invalid host message") from exc
                        if isinstance(data, dict) and data.get("type") == "ids":
                            ids = data.get("ids")
                            if not isinstance(ids, list):
                                raise ValueError("Invalid Teleport ID list")
                            validated = {validate_id(value) for value in ids}
                            async with self.lock:
                                previous = self.active_ids()
                                self.host_ids[socket] = validated
                                if self.active_ids() != previous:
                                    await self.notify_ids()
                            continue
                    teleport_id, update = parse_image_message(message)
                    await self.publish(teleport_id, update)
                except ValueError as exc:
                    await self.send(socket, json.dumps({"type": "error", "message": str(exc)}))
        finally:
            async with self.lock:
                previous = self.active_ids()
                self.hosts.discard(socket)
                self.host_ids.pop(socket, None)
                if self.active_ids() != previous:
                    await self.notify_ids()
        return socket

    async def client(self, request: web.Request) -> web.WebSocketResponse:
        socket = web.WebSocketResponse(heartbeat=30, max_msg_size=MAX_HEADER_BYTES + 1)
        await socket.prepare(request)
        try:
            async for message in socket:
                try:
                    if socket in self.clients or message.type != WSMsgType.TEXT:
                        raise ValueError("Expected one client registration")
                    registration = json.loads(message.data)
                    if not isinstance(registration, dict) or registration.get("type") != "register":
                        raise ValueError("Invalid client registration")
                    client_id = validate_id(registration.get("clientId"))
                    teleport_id = validate_id(registration.get("teleportId"))
                    async with self.lock:
                        self.clients[socket] = (client_id, teleport_id)
                        await self.send(socket, json.dumps({"type": "ids", "ids": self.active_ids()}))
                        cached = self.cache.get(teleport_id)
                        if cached is not None:
                            self.cache.move_to_end(teleport_id)
                            await self.send(socket, cached.message)
                        await self.notify_hosts()
                except ValueError as exc:
                    await self.send(socket, json.dumps({"type": "error", "message": str(exc)}))
                    await socket.close()
                    break
        finally:
            async with self.lock:
                if self.clients.pop(socket, None) is not None:
                    await self.notify_hosts()
        return socket


def validate_id(value: object) -> str:
    if not isinstance(value, str) or len(value.encode("utf-8")) > MAX_HEADER_BYTES // 2:
        raise ValueError("Invalid Teleport or client ID")
    return value


def parse_image_message(message: WSMessage) -> tuple[str, ImageUpdate]:
    if message.type == WSMsgType.TEXT:
        if len(message.data.encode("utf-8")) > MAX_HEADER_BYTES:
            raise ValueError("Image URL message is too large")
        try:
            header = json.loads(message.data)
        except json.JSONDecodeError as exc:
            raise ValueError("Invalid image message") from exc
        if not isinstance(header, dict) or header.get("type") != "image":
            raise ValueError("Invalid image message")
        url = header.get("url")
        if (
            not isinstance(url, str)
            or not url.startswith("/")
            or url.startswith("//")
            or "\\" in url
            or "\r" in url
            or "\n" in url
        ):
            raise ValueError("Image URL must be a server-relative path")
        return validate_id(header.get("teleportId")), ImageUpdate(
            message.data, len(url.encode("utf-8"))
        )
    if message.type == WSMsgType.BINARY:
        data = message.data
        if len(data) < 4:
            raise ValueError("Invalid image frame")
        header_size = struct.unpack_from("!I", data)[0]
        if header_size > MAX_HEADER_BYTES or len(data) < 4 + header_size:
            raise ValueError("Invalid image frame header")
        try:
            header = json.loads(data[4 : 4 + header_size])
        except ValueError as exc:
            raise ValueError("Invalid image frame header") from exc
        if not isinstance(header, dict) or header.get("type") != "image":
            raise ValueError("Invalid image frame header")
        mime = header.get("mime")
        if not isinstance(mime, str) or not mime.startswith("image/") or len(mime) > 128:
            raise ValueError("Invalid image MIME type")
        size = len(data) - 4 - header_size
        if size > MAX_IMAGE_BYTES:
            raise ValueError("Image exceeds the 128 MiB limit")
        return validate_id(header.get("teleportId")), ImageUpdate(data, size)
    raise ValueError("Unsupported WebSocket message")


def setup_routes(routes: web.RouteTableDef, extension_name: str = "teleport") -> TeleportRelay:
    relay = TeleportRelay()

    async def teleport_index(request: web.Request) -> web.HTTPFound:
        location = f"/extensions/{extension_name}/client.html"
        if request.rel_url.query_string:
            location = f"{location}?{request.rel_url.query_string}"
        return web.HTTPFound(location)

    routes.get("/teleport")(teleport_index)
    routes.get("/teleport/ws/host")(relay.host)
    routes.get("/teleport/ws/client")(relay.client)
    return relay
