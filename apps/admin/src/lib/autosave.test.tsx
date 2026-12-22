// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutosave } from "./autosave";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useAutosave", () => {
  it("debounces: many edits in a burst make one save with the last value", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave<string>(save, 500));
    act(() => {
      result.current.queue("a");
      result.current.queue("ab");
      result.current.queue("abc");
    });
    expect(result.current.status).toBe("dirty");
    expect(save).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("abc");
    expect(result.current.status).toBe("saved");
  });

  it("flush saves immediately", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave<number>(save, 10_000));
    act(() => result.current.queue(1));
    await act(async () => {
      await result.current.flush();
    });
    expect(save).toHaveBeenCalledWith(1);
    expect(result.current.status).toBe("saved");
  });

  it("shows an error, keeps the value, and retry writes it", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave<string>(save, 100));
    act(() => result.current.queue("x"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe("offline");
    await act(async () => {
      await result.current.retry();
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("x");
    expect(result.current.status).toBe("saved");
  });

  it("a newer value queued during a save is also written, and the last write wins", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const calls: string[] = [];
    const save = vi.fn(async (v: string) => {
      calls.push(v);
      if (v === "one") await gate;
    });
    const { result } = renderHook(() => useAutosave<string>(save, 50));
    act(() => result.current.queue("one"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(result.current.status).toBe("saving");
    act(() => result.current.queue("two"));
    release();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(calls).toEqual(["one", "two"]);
    expect(result.current.status).toBe("saved");
  });
});
