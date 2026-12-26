import { buildDocumentLoader, SchemaDirectory } from '@finos/calm-shared';
import type { DocumentLoaderOptions } from '@finos/calm-shared';
import { parentPort, workerData } from 'worker_threads';
import { RequestValidator, ValidationRequest } from './request-validator';

export interface ValidationWorkerData {
    documentLoaderOptions: DocumentLoaderOptions;
    debug: boolean;
}

/** Answers the requests that ValidationPool sends to this thread, one at a time. */
export function startValidationWorker(): void {
    const { documentLoaderOptions, debug } = workerData as ValidationWorkerData;
    const validator = new RequestValidator(new SchemaDirectory(buildDocumentLoader(documentLoaderOptions), debug), debug);

    parentPort!.on('message', async (request: ValidationRequest) => {
        parentPort!.postMessage(await validator.validate(request));
    });
}
