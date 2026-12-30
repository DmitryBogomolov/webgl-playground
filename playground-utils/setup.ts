import type { RuntimeParams, EventProxy } from 'lib';
import { Runtime } from 'lib';
import { createLogger } from './logger';
import { hasUrlParam } from './url';

export type Disposable = { dispose(): void } | (() => void);
export interface MainFuncInput {
    readonly setup: typeof setup;
    readonly renderOnChange: typeof renderOnChange;
}
export type MainFuncOutput = void | Disposable[];

export function setup(params?: Partial<RuntimeParams>): { runtime: Runtime; container: HTMLElement } {
    const container = document.querySelector<HTMLElement>(PLAYGROUND_ROOT)!;
    const log = !hasUrlParam('no-logger') ? createLogger() : undefined;
    const runtime = new Runtime({
        element: container,
        log,
        ...params,
    });
    return { runtime, container };
}

export function disposeAll(disposables: Iterable<Disposable>): void {
    for (const disposable of disposables) {
        if ('dispose' in disposable) {
            disposable.dispose();
        } else {
            disposable();
        }
    }
}

export type Changeble = EventProxy | { changed(): EventProxy } | { readonly changed: EventProxy };

export function renderOnChange(
    runtime: Runtime,
    targets: Iterable<Changeble>,
): () => void {
    for (const changeable of targets) {
        proxy(changeable).on(update);
    }

    return () => {
        for (const changeable of targets) {
            proxy(changeable).off(update);
        }
    };

    function proxy(target: Changeble): EventProxy {
        if ('changed' in target) {
            return typeof target.changed === 'function' ? target.changed() : target.changed;
        }
        return target;
    }

    function update(): void {
        runtime.requestFrameRender();
    }
}
