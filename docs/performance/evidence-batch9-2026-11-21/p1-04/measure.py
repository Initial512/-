"""Measure local chunk parsing and transport reuse without outbound connections."""

import io
from pathlib import Path
from statistics import median
import sys
from tempfile import TemporaryDirectory
from time import perf_counter_ns
import http.client

root = Path(__file__).resolve().parents[4]
sys.path[:0] = [str(root / "backend"), str(root / "backend/tests")]

from app.deepseek_transport import StrictChunkedResponse
from test_deepseek_pool import CHUNKED, CHUNKED_HEAD, pool, post

WRONG_DELIMITER = CHUNKED_HEAD + b"2\r\n{}xx0\r\n\r\n"
BAD_TRAILER = CHUNKED_HEAD + b"2\r\n{}\r\n0\r\nX-Test: invalid\n\r\n"


class BufferedResponse:
    def __init__(self, wire):
        self.wire = wire

    def makefile(self, mode):
        return io.BytesIO(self.wire)


def parse(wire):
    with StrictChunkedResponse(BufferedResponse(wire)) as response:
        response.begin()
        try:
            while response.read1(65536):
                pass
        except http.client.HTTPException:
            return False
        return response.chunked_end_verified


def measure_parser(name, wire):
    samples = []
    accepted = 0
    for _ in range(10_000):
        start = perf_counter_ns()
        accepted += parse(wire)
        samples.append(perf_counter_ns() - start)
    print(f"parser {name}: accepted={accepted}/{len(samples)} median={median(samples)/1000:.2f} us")


def measure_pool(name, wire):
    with TemporaryDirectory() as directory:
        fixture = pool.__wrapped__(Path(directory))
        transport, replies, received, opened, _ = next(fixture)
        samples = []
        accepted = 0
        try:
            for _ in range(200):
                replies.append(wire)
                start = perf_counter_ns()
                try:
                    post(transport)
                    accepted += 1
                except ConnectionError:
                    pass
                samples.append(perf_counter_ns() - start)
            assert len(received) == len(samples)
            slots = sum(transport._slots.acquire(blocking=False) for _ in range(4))
            for _ in range(slots):
                transport._slots.release()
            print(
                f"pool {name}: accepted={accepted}/{len(samples)} "
                f"median={median(samples)/1000:.2f} us opened={len(opened)} "
                f"reused={len(received)-len(opened)} available_slots={slots}/4"
            )
        finally:
            next(fixture, None)


if __name__ == "__main__":
    print(sys.executable, sys.version)
    for name, wire in (
        ("valid_with_trailer", CHUNKED),
        ("wrong_data_delimiter", WRONG_DELIMITER),
        ("invalid_trailer", BAD_TRAILER),
    ):
        measure_parser(name, wire)
        measure_pool(name, wire)
