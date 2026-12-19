import type { ELK, ELKConstructorArguments } from 'elkjs/lib/elk-api.js';

type ElkConstructor = new (args?: ELKConstructorArguments) => ELK;

// elkjs is CJS, so the default export can be nested, as in calm-diagram.
const constructorOf = (module: { default: unknown }): ElkConstructor => {
    const value = module.default as ElkConstructor & { default?: ElkConstructor };
    return value.default ?? value;
};

let shared: Promise<ELK> | undefined;
let current: ELK | undefined;

/**
 * ELK in a web worker, so that a large layout does not block the page. Where there is no Worker, as in tests, ELK
 * runs on the main thread. Each import loads only when a diagram or a lens first needs a layout.
 */
export function sharedElk(): Promise<ELK> {
    shared ??= (typeof Worker === 'undefined'
        ? import('elkjs/lib/elk.bundled.js').then((module) => new (constructorOf(module))())
        : Promise.all([import('elkjs/lib/elk-api.js'), import('elkjs/lib/elk-worker.min.js?url')]).then(
              ([module, { default: workerUrl }]) => new (constructorOf(module))({ workerUrl }),
          )
    ).then((elk) => {
        current = elk;
        return elk;
    }).catch((error) => {
        shared = undefined;
        return Promise.reject(error);
    });
    return shared;
}

/**
 * Stops the worker of a layout that ran too long. The next layout starts a new one. A late timeout of an old layout
 * stops only its own worker, never the one that replaced it.
 */
export function resetElk(stuck: object) {
    if (current === stuck) {
        shared = undefined;
        current = undefined;
    }
    (stuck as Partial<ELK>).terminateWorker?.();
}
