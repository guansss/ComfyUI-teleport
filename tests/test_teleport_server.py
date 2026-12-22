import asyncio
import json
import struct
import unittest
from typing import cast
from unittest.mock import AsyncMock, Mock, patch

from aiohttp import WSMessage, WSMsgType, web
from aiohttp.test_utils import TestClient, TestServer

from teleport_server import (
    MAX_CACHE_BYTES,
    MAX_IMAGE_BYTES,
    ImageUpdate,
    TeleportRelay,
    parse_image_message,
    setup_routes,
)


def image_frame(teleport_id, data):
    header = json.dumps(
        {"type": "image", "teleportId": teleport_id, "mime": "image/png"}
    ).encode()
    return struct.pack("!I", len(header)) + header + data


def run_without_loop(coroutine):
    async def gather(*awaitables):
        return [await awaitable for awaitable in awaitables]

    async def wait_for(awaitable, _timeout):
        return await awaitable

    with (
        patch("teleport_server.asyncio.gather", gather),
        patch("teleport_server.asyncio.wait_for", wait_for),
    ):
        try:
            coroutine.send(None)
        except StopIteration as result:
            return result.value
        raise AssertionError("Coroutine unexpectedly suspended")


class FakeSocket:
    def __init__(self, messages=()):
        self.messages = iter(messages)
        self.sent = []
        self.closed = False

    async def prepare(self, _request):
        pass

    def __aiter__(self):
        return self

    async def __anext__(self):
        try:
            return next(self.messages)
        except StopIteration:
            raise StopAsyncIteration from None

    async def send_str(self, message):
        self.sent.append(message)

    async def send_bytes(self, message):
        self.sent.append(message)

    async def close(self):
        self.closed = True


class CacheTests(unittest.TestCase):
    def test_websocket_routes_use_teleport_prefix(self):
        app = web.Application()
        routes = web.RouteTableDef()
        setup_routes(routes)
        app.add_routes(routes)
        paths = {route.resource.canonical for route in app.router.routes() if route.resource}
        self.assertIn("/teleport/ws/host", paths)
        self.assertIn("/teleport/ws/client", paths)
        self.assertNotIn("/teleport/ws/ids", paths)
        self.assertNotIn("/teleport/ids", paths)

    def test_lru_limits_and_oversized_invalidation(self):
        relay = TeleportRelay(cache_bytes=5, cache_ids=2)
        relay.cache_update("A", ImageUpdate("aa", 2))
        relay.cache_update("B", ImageUpdate("bb", 2))
        relay.cache.move_to_end("A")
        relay.cache_update("C", ImageUpdate("cc", 2))
        self.assertEqual(list(relay.cache), ["A", "C"])
        self.assertEqual(relay.cache_size, 4)
        relay.cache_update("A", ImageUpdate("large", 6))
        self.assertEqual(list(relay.cache), ["C"])
        self.assertEqual(relay.cache_size, 2)

    def test_exact_cache_byte_limit(self):
        relay = TeleportRelay()
        relay.cache_update("A", ImageUpdate("exact", MAX_CACHE_BYTES))
        self.assertIn("A", relay.cache)
        relay.cache_update("A", ImageUpdate("oversize", MAX_CACHE_BYTES + 1))
        self.assertNotIn("A", relay.cache)
        self.assertEqual(relay.cache_size, 0)

    def test_exact_cache_id_limit(self):
        relay = TeleportRelay()
        for index in range(100):
            relay.cache_update(str(index), ImageUpdate("image", 1))
        self.assertEqual(len(relay.cache), 100)
        relay.cache_update("100", ImageUpdate("image", 1))
        self.assertEqual(len(relay.cache), 100)
        self.assertNotIn("0", relay.cache)

    def test_exact_image_size_limit(self):
        data = bytes(MAX_IMAGE_BYTES + 1)
        exact = image_frame("A", memoryview(data)[:-1])
        teleport_id, update = parse_image_message(WSMessage(WSMsgType.BINARY, exact, None))
        self.assertEqual((teleport_id, update.size), ("A", MAX_IMAGE_BYTES))
        del exact, update
        oversized = image_frame("A", data)
        with self.assertRaisesRegex(ValueError, "128 MiB"):
            parse_image_message(WSMessage(WSMsgType.BINARY, oversized, None))

    def test_rejects_malformed_and_external_image_urls(self):
        for url in ("//other.example/a", "/\\other.example/a", "https://other.example/a"):
            message = json.dumps({"type": "image", "teleportId": "A", "url": url})
            with self.subTest(url=url), self.assertRaises(ValueError):
                parse_image_message(WSMessage(WSMsgType.TEXT, message, None))

    def test_publish_routes_only_to_matching_clients_and_survives_send_failure(self):
        relay = TeleportRelay()
        good = AsyncMock()
        failed = AsyncMock()
        other = AsyncMock()
        failed.send_str.side_effect = ConnectionError("closed")
        relay.clients = {good: ("one", "A"), failed: ("two", "A"), other: ("three", "B")}

        update = ImageUpdate("image", 5)
        with self.assertLogs("teleport_server", level="WARNING"):
            run_without_loop(relay.publish("A", update))
        good.send_str.assert_awaited_once_with("image")
        failed.close.assert_awaited_once()
        other.send_str.assert_not_awaited()
        self.assertEqual(relay.cache["A"], update)

    def test_client_registration_replays_cache_and_notifies_hosts(self):
        relay = TeleportRelay()
        host = FakeSocket()
        relay.hosts.add(cast(web.WebSocketResponse, host))
        relay.host_ids[cast(web.WebSocketResponse, host)] = {"B", "A"}
        relay.cache_update("A", ImageUpdate("cached", 6))
        registration = json.dumps({"type": "register", "clientId": "one", "teleportId": "A"})
        client = FakeSocket([WSMessage(WSMsgType.TEXT, registration, None)])
        with patch("teleport_server.web.WebSocketResponse", return_value=client):
            run_without_loop(relay.client(Mock(spec=web.Request)))
        self.assertEqual(json.loads(client.sent[0]), {"type": "ids", "ids": ["A", "B"]})
        self.assertEqual(client.sent[1], "cached")
        self.assertEqual(json.loads(host.sent[0])["clients"], [{"clientId": "one", "teleportId": "A"}])
        self.assertEqual(json.loads(host.sent[1])["clients"], [])
        self.assertEqual(relay.clients, {})

    def test_host_handler_reports_invalid_message_and_delivers_valid_frame(self):
        relay = TeleportRelay()
        viewer = FakeSocket()
        relay.clients[cast(web.WebSocketResponse, viewer)] = ("one", "A")
        frame = image_frame("A", b"preview")
        host = FakeSocket(
            [WSMessage(WSMsgType.TEXT, "bad json", None), WSMessage(WSMsgType.BINARY, frame, None)]
        )
        with patch("teleport_server.web.WebSocketResponse", return_value=host):
            run_without_loop(relay.host(Mock(spec=web.Request)))
        self.assertEqual(json.loads(host.sent[0])["type"], "clients")
        self.assertEqual(json.loads(host.sent[1])["type"], "error")
        self.assertEqual(viewer.sent, [frame])
        self.assertEqual(relay.cache["A"].message, frame)
        self.assertEqual(relay.hosts, set())

    def test_host_id_snapshots_merge_and_are_removed_on_disconnect(self):
        relay = TeleportRelay()
        other = FakeSocket()
        watcher = FakeSocket()
        second_watcher = FakeSocket()
        relay.host_ids[cast(web.WebSocketResponse, other)] = {"B", "C"}
        relay.clients[cast(web.WebSocketResponse, watcher)] = ("watcher", "A")
        relay.clients[cast(web.WebSocketResponse, second_watcher)] = ("watcher2", "other")
        messages = [
            WSMessage(WSMsgType.TEXT, json.dumps({"type": "ids", "ids": ["B", "A", "A"]}), None),
            WSMessage(WSMsgType.TEXT, json.dumps({"type": "ids", "ids": ["D"]}), None),
            WSMessage(WSMsgType.TEXT, json.dumps({"type": "ids", "ids": [1]}), None),
        ]
        host = FakeSocket(messages)
        with patch("teleport_server.web.WebSocketResponse", return_value=host):
            run_without_loop(relay.host(Mock(spec=web.Request)))
        self.assertEqual(
            [json.loads(message)["ids"] for message in watcher.sent],
            [["A", "B", "C"], ["B", "C", "D"], ["B", "C"]],
        )
        self.assertEqual(second_watcher.sent, watcher.sent)
        self.assertEqual(json.loads(host.sent[-1])["type"], "error")
        self.assertEqual(relay.active_ids(), ["B", "C"])

    def test_oversized_cache_entry_is_forwarded_but_not_replayed(self):
        relay = TeleportRelay(cache_bytes=3)
        viewer = FakeSocket()
        relay.clients[cast(web.WebSocketResponse, viewer)] = ("one", "A")
        relay.cache_update("A", ImageUpdate("old", 3))
        frame = image_frame("A", b"1234")
        host = FakeSocket([WSMessage(WSMsgType.BINARY, frame, None)])
        with patch("teleport_server.web.WebSocketResponse", return_value=host):
            run_without_loop(relay.host(Mock(spec=web.Request)))
        self.assertEqual(viewer.sent, [frame])
        self.assertNotIn("A", relay.cache)

        registration = json.dumps({"type": "register", "clientId": "two", "teleportId": "A"})
        newcomer = FakeSocket([WSMessage(WSMsgType.TEXT, registration, None)])
        with patch("teleport_server.web.WebSocketResponse", return_value=newcomer):
            run_without_loop(relay.client(Mock(spec=web.Request)))
        self.assertEqual(json.loads(newcomer.sent[0]), {"type": "ids", "ids": []})
        self.assertEqual(len(newcomer.sent), 1)


class RelayTests(unittest.IsolatedAsyncioTestCase):
    async def receive_json(self, socket):
        return await asyncio.wait_for(socket.receive_json(), 3)

    async def asyncSetUp(self):
        app = web.Application()
        routes = web.RouteTableDef()
        self.relay = setup_routes(routes)
        app.add_routes(routes)
        self.server = TestServer(app)
        self.client = TestClient(self.server)
        await self.client.start_server()
        self.sockets = []

    async def asyncTearDown(self):
        for socket in self.sockets:
            await socket.close()
        await self.client.close()

    async def host(self):
        socket = await self.client.ws_connect("/teleport/ws/host")
        self.sockets.append(socket)
        await self.receive_json(socket)
        return socket

    async def viewer(self, client_id, teleport_id):
        socket = await self.client.ws_connect("/teleport/ws/client")
        self.sockets.append(socket)
        await socket.send_json(
            {"type": "register", "clientId": client_id, "teleportId": teleport_id}
        )
        self.assertEqual((await self.receive_json(socket))["type"], "ids")
        return socket

    async def test_routing_multiple_hosts_viewers_replay_and_disconnect(self):
        host1 = await self.host()
        host2 = await self.host()
        await self.receive_json(host1)
        viewer1 = await self.viewer("one", "A")
        await self.receive_json(host1)
        await self.receive_json(host2)
        viewer2 = await self.viewer("two", "A")
        await self.receive_json(host1)
        await self.receive_json(host2)
        viewer_b = await self.viewer("three", "B")
        snapshot = await self.receive_json(host1)
        await self.receive_json(host2)
        self.assertEqual(len(snapshot["clients"]), 3)

        message = {"type": "image", "teleportId": "A", "url": "/view?filename=a"}
        await host2.send_json(message)
        self.assertEqual(await self.receive_json(viewer1), message)
        self.assertEqual(await self.receive_json(viewer2), message)
        with self.assertRaises(asyncio.TimeoutError):
            await asyncio.wait_for(viewer_b.receive(), 0.1)

        viewer3 = await self.viewer("four", "A")
        self.assertEqual(await self.receive_json(viewer3), message)
        await self.receive_json(host1)
        await self.receive_json(host2)
        await viewer3.close()
        snapshot = await self.receive_json(host1)
        await self.receive_json(host2)
        self.assertEqual(len(snapshot["clients"]), 3)

    async def test_binary_live_forwarding_and_size_rejection(self):
        self.relay.cache_bytes = 3
        host = await self.host()
        viewer = await self.viewer("one", "A")
        await self.receive_json(host)
        await host.send_str(
            json.dumps({"type": "image", "teleportId": "A", "url": "/x"})
        )
        await asyncio.wait_for(viewer.receive(), 3)
        frame = image_frame("A", b"1234")
        await host.send_bytes(frame)
        response = await asyncio.wait_for(viewer.receive(), 3)
        self.assertEqual(response.type, WSMsgType.BINARY)
        self.assertEqual(response.data, frame)
        self.assertNotIn("A", self.relay.cache)
        with patch("teleport_server.MAX_IMAGE_BYTES", 4):
            await host.send_bytes(image_frame("A", b"12345"))
            error = await self.receive_json(host)
        self.assertIn("128 MiB", error["message"])

    async def test_invalid_messages_report_errors(self):
        host = await self.host()
        await host.send_str('{"type":"image","teleportId":"A","url":"/\\\\evil"}')
        self.assertEqual((await self.receive_json(host))["type"], "error")
        viewer = await self.client.ws_connect("/teleport/ws/client")
        self.sockets.append(viewer)
        await viewer.send_str("not json")
        self.assertEqual((await self.receive_json(viewer))["type"], "error")
        self.assertEqual((await asyncio.wait_for(viewer.receive(), 3)).type, WSMsgType.CLOSE)

    async def test_send_failure_is_reported_and_socket_closed(self):
        socket = AsyncMock()
        socket.send_str.side_effect = ConnectionError("closed")
        with self.assertLogs("teleport_server", level="WARNING"):
            self.assertFalse(await self.relay.send(socket, "message"))
        socket.close.assert_awaited_once()

    async def test_active_ids_union_updates_and_disconnect(self):
        watcher = await self.viewer("watcher", "A")
        first = await self.host()
        second = await self.host()
        await self.receive_json(first)

        await first.send_json({"type": "ids", "ids": ["B", "A", "A"]})
        self.assertEqual((await self.receive_json(watcher))["ids"], ["A", "B"])
        await second.send_json({"type": "ids", "ids": ["B", "C"]})
        self.assertEqual((await self.receive_json(watcher))["ids"], ["A", "B", "C"])
        await first.send_json({"type": "ids", "ids": ["D"]})
        self.assertEqual((await self.receive_json(watcher))["ids"], ["B", "C", "D"])
        await second.close()
        self.assertEqual((await self.receive_json(watcher))["ids"], ["D"])
        await first.close()
        self.assertEqual((await self.receive_json(watcher))["ids"], [])

    async def test_invalid_id_snapshot_preserves_previous_ids(self):
        host = await self.host()
        watcher = await self.viewer("watcher", "A")
        await self.receive_json(host)
        await host.send_json({"type": "ids", "ids": ["A"]})
        await self.receive_json(watcher)
        await host.send_json({"type": "ids", "ids": ["B", 1]})
        self.assertEqual((await self.receive_json(host))["type"], "error")
        self.assertEqual(self.relay.active_ids(), ["A"])
