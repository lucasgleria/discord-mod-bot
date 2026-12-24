import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Scheduler } from "../../src/core/scheduler";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("runs every interval, starting after the first one", async () => {
  const run = vi.fn().mockResolvedValue(undefined);
  const ctx = { id: "ctx" };
  const s = new Scheduler<typeof ctx>({ error: vi.fn() });
  s.start([{ name: "j", intervalMs: 1000, run }], ctx);
  await vi.advanceTimersByTimeAsync(999);
  expect(run).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2001);
  expect(run).toHaveBeenCalledTimes(3);
  expect(run).toHaveBeenCalledWith(ctx);
  s.stop();
});

test("keeps running after an error and logs the job name", async () => {
  const error = vi.fn();
  const boom = new Error("boom");
  const run = vi.fn().mockRejectedValueOnce(boom).mockResolvedValue(undefined);
  const s = new Scheduler({ error });
  s.start([{ name: "j", intervalMs: 1000, run }], {});
  await vi.advanceTimersByTimeAsync(2000);
  expect(error).toHaveBeenCalledOnce();
  expect(error).toHaveBeenCalledWith({ err: boom, job: "j" }, expect.any(String));
  expect(run).toHaveBeenCalledTimes(2);
  s.stop();
});

test("survives a job that throws synchronously", async () => {
  const error = vi.fn();
  const run = vi.fn(() => {
    throw new Error("boom");
  });
  const s = new Scheduler({ error });
  s.start([{ name: "j", intervalMs: 1000, run }], {});
  await vi.advanceTimersByTimeAsync(2000);
  expect(run).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledTimes(2);
  s.stop();
});

test("does not overlap a slow run, and other jobs keep going", async () => {
  let release!: () => void;
  const slow = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const fast = vi.fn().mockResolvedValue(undefined);
  const s = new Scheduler({ error: vi.fn() });
  s.start(
    [
      { name: "slow", intervalMs: 1000, run: slow },
      { name: "fast", intervalMs: 1000, run: fast },
    ],
    {},
  );
  await vi.advanceTimersByTimeAsync(3000);
  expect(slow).toHaveBeenCalledTimes(1);
  expect(fast).toHaveBeenCalledTimes(3);
  release();
  await vi.advanceTimersByTimeAsync(1000);
  expect(slow).toHaveBeenCalledTimes(2);
  s.stop();
});

test("stop prevents further runs", async () => {
  const run = vi.fn().mockResolvedValue(undefined);
  const s = new Scheduler({ error: vi.fn() });
  s.start([{ name: "j", intervalMs: 1000, run }], {});
  await vi.advanceTimersByTimeAsync(1000);
  s.stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(run).toHaveBeenCalledTimes(1);
});
