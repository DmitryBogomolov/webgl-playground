import { logger } from '../src/common/logger';
import { createLogger } from './logger';

describe('playground logger', () => {
    const key = 'webgl-playground:logs';
    const originalRequest = globalThis.requestIdleCallback;
    const callbacks: IdleRequestCallback[] = [];

    function idle(time = 10, didTimeout = false): void {
        const callback = callbacks.shift()!;
        callback({ didTimeout, timeRemaining: () => time });
    }

    beforeEach(() => {
        globalThis.requestIdleCallback = (callback) => callbacks.push(callback);
        jest.spyOn(console, 'info').mockReturnValue(undefined);
        jest.spyOn(console, 'warn').mockReturnValue(undefined);
        jest.spyOn(console, 'error').mockReturnValue(undefined);
    });

    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
        globalThis.requestIdleCallback = originalRequest;
        callbacks.length = 0;
        localStorage.clear();
    });

    it('writes a single ordered batch for loggers sharing the runtime handler', () => {
        const write = jest.spyOn(Storage.prototype, 'setItem');
        const root = logger(createLogger(), { prefix: 'runtime' });
        const child = logger(root.handler, { prefix: 'program' });
        root.info('init');
        child.warn('warning');

        expect(callbacks).toHaveLength(1);
        expect(write).not.toHaveBeenCalled();
        idle();
        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith(key, JSON.stringify([
            { kind: 'INFO', message: 'runtime: init' },
            { kind: 'WARNING', message: 'program: warning' },
        ]));
        expect(console.info).toHaveBeenCalledWith('runtime: init');
        expect(console.warn).toHaveBeenCalledWith('program: warning');
    });

    it('flushes errors to the console immediately but stores them only when idle', () => {
        const log = createLogger();
        log('INFO', 'start');
        log('ERROR', 'failed');
        expect(console.info).toHaveBeenCalledWith('start');
        expect(console.error).toHaveBeenCalledWith('failed');
        expect(localStorage.getItem(key)).toBeNull();

        idle(0);
        expect(localStorage.getItem(key)).toBeNull();
        idle();
        expect(localStorage.getItem(key)).toEqual(JSON.stringify([
            { kind: 'INFO', message: 'start' },
            { kind: 'ERROR', message: 'failed' },
        ]));
        expect(console.error).toHaveBeenCalledTimes(1);
        expect(callbacks).toHaveLength(0);
    });

    it('makes progress one batch at a time on timeout', () => {
        const log = createLogger();
        for (let i = 0; i < 33; ++i) {
            log('INFO', String(i));
        }
        idle(0, true);
        expect(console.info).toHaveBeenCalledTimes(32);
        expect(callbacks).toHaveLength(1);
        idle(0, true);
        expect(console.info).toHaveBeenCalledTimes(33);
        expect(JSON.parse(localStorage.getItem(key)!)).toHaveLength(33);
        expect(callbacks).toHaveLength(0);
    });

    it('retains only the latest 128 entries across logger instances', () => {
        const write = jest.spyOn(Storage.prototype, 'setItem');
        const first = createLogger();
        for (let i = 0; i < 130; ++i) {
            first('INFO', String(i));
        }
        idle();
        expect(write).toHaveBeenCalledTimes(1);
        createLogger()('INFO', '130');
        idle();
        const expected = Array.from({ length: 128 }, (_, i) => ({ kind: 'INFO', message: String(i + 3) }));
        expect(localStorage.getItem(key)).toEqual(JSON.stringify(expected));
    });

    it.each(['bad json', '{}', '[null, {"kind":"other"}]'])('recovers from invalid history: %s', (data) => {
        localStorage.setItem(key, data);
        localStorage.setItem('other', 'keep');
        createLogger()('INFO', 'fresh');
        idle();
        expect(localStorage.getItem(key)).toEqual(JSON.stringify([{ kind: 'INFO', message: 'fresh' }]));
        expect(localStorage.getItem('other')).toBe('keep');
    });

    it('keeps console output when storage access is blocked', () => {
        jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
            throw new DOMException('denied', 'SecurityError');
        });
        createLogger()('WARNING', 'still visible');
        idle();
        expect(console.warn).toHaveBeenCalledWith('still visible');
        expect(callbacks).toHaveLength(0);
    });

    it('defers writes with a timer when idle callbacks are unavailable', () => {
        jest.useFakeTimers();
        Reflect.deleteProperty(globalThis, 'requestIdleCallback');
        createLogger()('INFO', 'fallback');
        expect(localStorage.getItem(key)).toBeNull();
        jest.runAllTimers();
        expect(localStorage.getItem(key)).toEqual(JSON.stringify([{ kind: 'INFO', message: 'fallback' }]));
    });

    it('continues logging after a failed write', () => {
        const log = createLogger();
        jest.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        log('ERROR', 'first');
        idle();
        expect(console.error).toHaveBeenCalledWith('first');
        log('INFO', 'next');
        idle();
        expect(localStorage.getItem(key)).toEqual(JSON.stringify([{ kind: 'INFO', message: 'next' }]));
    });
});
