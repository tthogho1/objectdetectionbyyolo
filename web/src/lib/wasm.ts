// Shared lazy WASM module loader (idempotent, used by crop.ts and tracker.ts
// so the `yolo_wasm` module and its memory are initialized only once).
import initWasm from '../../pkg/yolo_wasm';

let wasmInit: Promise<void> | null = null;

/** Lazily initialize the WASM module (idempotent, shared across callers). */
export function ensureWasmReady(): Promise<void> {
  if (!wasmInit) {
    wasmInit = initWasm().then(() => undefined);
  }
  return wasmInit;
}
