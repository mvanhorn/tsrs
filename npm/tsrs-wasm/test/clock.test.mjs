// Regression: WASI clock_time_get lost sub-microsecond precision in float64 arithmetic and clock_time_get /
// clock_res_get accepted unsupported clock IDs instead of returning EINVAL (issue #994).
import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryFileSystem, runTsc } from "../core.js";

test("WASI clock_time_get keeps nanosecond precision and rejects unsupported clock IDs", () => {
    const str = (s) => [s.length, ...Buffer.from(s)];
    const section = (id, ...items) => [id, items.flat().length + 1, items.length, ...items.flat()];
    const exports = [["memory", 2, 0], ["tsrs_input", 0, 2], ["tsrs_run", 0, 3], ["tsrs_output", 0, 4], ["tsrs_output_len", 0, 4]];
    const runOps = [
        0,
        0x41, 0, 0x28, 2, 0, 0x04, 0x7f, // if (i32.load(0)) -> i32
        0x41, 4, 0x28, 2, 0, 0x41, 8, 0x10, 1, // clock_res_get(i32.load(4), 8)
        0x05,
        0x41, 4, 0x28, 2, 0, 0x42, 0, 0x41, 8, 0x10, 0, // clock_time_get(i32.load(4), 0, 8)
        0x0b, 0x0b,
    ];
    const bytes = [
        ...[0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
        ...section(1, [0x60, 3, 0x7f, 0x7e, 0x7f, 1, 0x7f], [0x60, 2, 0x7f, 0x7f, 1, 0x7f], [0x60, 1, 0x7f, 1, 0x7f], [0x60, 0, 1, 0x7f]),
        ...section(2, [...str("wasi_snapshot_preview1"), ...str("clock_time_get"), 0, 0], [...str("wasi_snapshot_preview1"), ...str("clock_res_get"), 0, 1]),
        ...section(3, [2], [3], [3]),
        ...section(5, [0, 1]),
        ...section(7, ...exports.map(([name, kind, index]) => [...str(name), kind, index])),
        ...section(10, [4, 0, 0x41, 32, 0x0b], [runOps.length, ...runOps], [4, 0, 0x41, 8, 0x0b]),
    ];
    const mod = new WebAssembly.Module(new Uint8Array(bytes));
    const call = (kind, id) => {
        const r = runTsc(mod, { cwd: "/", args: [], flags: 0 }, memoryFileSystem(), {
            beforeRun(memory) {
                const v = new DataView(memory.buffer);
                v.setUint32(0, kind, true);
                v.setUint32(4, id, true);
            },
        });
        return [r.exitCode, new DataView(r.reply.buffer, r.reply.byteOffset, 8).getBigUint64(0, true)];
    };

    const prev = Object.getOwnPropertyDescriptor(globalThis, "performance");
    Object.defineProperty(globalThis, "performance", { value: { timeOrigin: 1794648456352, now: () => 1e10 + 0.000135 }, configurable: true });
    try {
        assert.deepEqual(call(0, 0), [0, 1804648456352000135n]);
        assert.deepEqual(call(0, 1), [0, 10000000000000135n]);
        assert.deepEqual(call(1, 0), [0, 1000n]);
        assert.deepEqual(call(1, 1), [0, 1000n]);
        assert.deepEqual(call(0, 2), [28, 0n]);
        assert.deepEqual(call(1, 2), [28, 0n]);
    } finally {
        if (prev) Object.defineProperty(globalThis, "performance", prev);
    }
});
