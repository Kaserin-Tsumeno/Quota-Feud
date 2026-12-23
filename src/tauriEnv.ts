/**
 * Tauri 运行环境封装。
 * 在浏览器里直接打开（`npm run dev` 预览）时没有 Tauri 后端，
 * 此时开发模式下自动切换到模拟数据（src/mock），生产构建不会包含模拟数据。
 */
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, type EventCallback } from "@tauri-apps/api/event";

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in (window as unknown as object);

type MockInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
let mockInvoke: MockInvoke | null = null;
let mockLoading: Promise<MockInvoke> | null = null;

async function getMock(): Promise<MockInvoke> {
  if (mockInvoke) return mockInvoke;
  if (!mockLoading) {
    mockLoading = import.meta.env.DEV
      ? import("./mock/mockBackend").then((m) => (mockInvoke = m.mockInvoke))
      : Promise.reject(new Error("Tauri backend unavailable"));
  }
  return mockLoading;
}

export async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) return tauriInvoke<T>(cmd, args);
  const m = await getMock();
  return (await m(cmd, args)) as T;
}

export function listen<T>(event: string, cb: EventCallback<T>): Promise<() => void> {
  if (isTauri) return tauriListen<T>(event, cb);
  return Promise.resolve(() => {});
}
