import { routeConnectors } from 'orthogonal-router';
import type { RerouteJob } from './reroute.js';

self.onmessage = (event: MessageEvent<RerouteJob>) => {
    const { shapes, connectors, options } = event.data;
    const { routes } = routeConnectors(shapes, connectors, options);
    self.postMessage([...routes]);
};
