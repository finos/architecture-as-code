import { parentPort } from 'worker_threads';
import { checkDocument, type ValidationInput } from './validation-check';

parentPort!.on('message', (input: ValidationInput) => parentPort!.postMessage(checkDocument(input)));
