import type { LogHandler, LogLevel } from 'lib';

interface Item {
    readonly kind: LogLevel;
    readonly message: string;
}

const handlers: Readonly<Record<LogLevel, (message: string) => void>> = {
    INFO: (message) => {
        console.info(message);
    },
    WARNING: (message) => {
        console.warn(message);
    },
    ERROR: (message) => {
        console.error(message);
    },
};

const REQUEST_OPTIONS: IdleRequestOptions = { timeout: 2000 };
const BATCH_SIZE = 32;
const STORAGE_KEY = 'webgl-playground:logs';
const HISTORY_LIMIT = 128;

function readHistory(data: string | null): Item[] {
    if (!data) {
        return [];
    }
    try {
        const history: unknown = JSON.parse(data);
        if (Array.isArray(history)) {
            return history.slice(-HISTORY_LIMIT).filter((item: unknown): item is Item =>
                typeof item === 'object' && item !== null
                && 'kind' in item && (item.kind === 'INFO' || item.kind === 'WARNING' || item.kind === 'ERROR')
                && 'message' in item && typeof item.message === 'string',
            );
        }
    } catch {
        // Replace malformed history with the current batch.
    }
    return [];
}

function store(items: Item[]): void {
    try {
        const history = readHistory(localStorage.getItem(STORAGE_KEY));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(history.concat(items).slice(-HISTORY_LIMIT)));
    } catch {
        // Blocked storage or a full quota must not interrupt rendering or console output.
    }
}

export function createLogger(): LogHandler {
    const queue: Item[] = [];
    let pending: Item[] = [];
    let scheduled = false;

    return (level, message) => {
        queue.push({ kind: level as LogLevel, message });
        if (level === 'ERROR') {
            process(queue.length);
        }
        schedule();
    };

    function schedule(): void {
        if (scheduled) {
            return;
        }
        scheduled = true;
        if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(handleIdle, REQUEST_OPTIONS);
        } else {
            setTimeout(handleIdle, 0);
        }
    }

    function handleIdle(deadline?: IdleDeadline): void {
        scheduled = false;
        if (!deadline || deadline.didTimeout) {
            // A timeout has no remaining idle budget. Still make bounded progress.
            process(BATCH_SIZE);
        } else {
            while (queue.length && deadline.timeRemaining() > 5) {
                process(BATCH_SIZE);
            }
        }
        if (pending.length && (!deadline || deadline.didTimeout || deadline.timeRemaining() > 5)) {
            store(pending);
            pending = [];
        }
        if (queue.length || pending.length) {
            schedule();
        }
    }

    function process(count: number): void {
        const items = queue.splice(0, count);
        for (const item of items) {
            handlers[item.kind]?.(item.message);
        }
        // Keep storage off the synchronous error path and write at most once per idle callback.
        pending = pending.concat(items).slice(-HISTORY_LIMIT);
    }
}
