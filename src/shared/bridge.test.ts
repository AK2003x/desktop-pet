import { afterAll, describe, expect, it, vi } from 'vitest';

const globalListen = vi.fn(async () => () => {});
const windowListen = vi.fn(async (_event: string, _cb: (e: { payload: unknown }) => void) => () => {});

vi.mock('@tauri-apps/api/event', () => ({ listen: globalListen }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ label: 'overlay-1', listen: windowListen }),
}));

// Must exist before bridge.ts is imported, because it decides isTauri at load time.
vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
const { on } = await import('./bridge');

afterAll(() => vi.unstubAllGlobals());

// Events sent with emit() still reach a window listener; only other windows' events are filtered out.
describe('on (Tauri)', () => {
  // A global listen() also receives events sent to other windows, so one overlay
  // would take another display's cursor position as its own.
  it('listens as the current window, not app-wide', async () => {
    const received: unknown[] = [];
    await on('cursor', (p) => received.push(p));

    expect(globalListen).not.toHaveBeenCalled();
    expect(windowListen).toHaveBeenCalledWith('cursor', expect.any(Function));
    windowListen.mock.calls[0][1]({ payload: { x: 1, y: 2 } });
    expect(received).toEqual([{ x: 1, y: 2 }]);
  });
});
