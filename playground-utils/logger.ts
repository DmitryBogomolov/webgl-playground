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

export function createLogger(): LogHandler {
    const queue: Item[] = [];
    let requestId = 0;

    return (level, message) => {
        push(level as LogLevel, message, level === 'ERROR');
    };

    function push(kind: LogLevel, message: string, flush: boolean = false): void {
        queue.push({ kind, message });
        if (flush) {
            process(queue.length);
        } else {
            schedule();
        }
    }

    function schedule(): void {
        requestId = requestId || requestIdleCallback(handleIdle, REQUEST_OPTIONS);
    }

    function handleIdle(deadline: IdleDeadline): void {
        requestId = 0;
        while (queue.length > 0) {
            const time = deadline.timeRemaining();
            if (time > 5) {
                process(BATCH_SIZE);
            } else {
                schedule();
                return;
            }
        }
    }

    function process(count: number): void {
        const items = queue.splice(0, count);
        for (const item of items) {
            handlers[item.kind]?.(item.message);
        }
    }
}
