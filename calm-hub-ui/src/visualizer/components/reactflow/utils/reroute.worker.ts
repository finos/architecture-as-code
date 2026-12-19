import { routeEach } from '@finos/calm-diagram/layout';
import type { RerouteJob } from './reroute.js';

self.onmessage = (event: MessageEvent<RerouteJob>) => {
    self.postMessage([...routeEach(event.data, event.data.options)]);
};
