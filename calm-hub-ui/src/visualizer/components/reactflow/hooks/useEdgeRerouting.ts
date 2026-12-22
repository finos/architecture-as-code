import { useEffect, useRef } from 'react';
import type { Edge, Node } from '@xyflow/react';
import { RerouteCancelled, rerouteJob, routeJob, withRoutes, type RerouteRun } from '../utils/reroute.js';

/**
 * Once a drag ends, or a saved layout stands, the edges whose route no longer fits get a new route. They are curves
 * until it arrives. A new drag, other moved edges or an unmount cancel the job in progress. A change that leaves the
 * job the same, such as a style, does not. While `animating` holds a value, as while an animation moves the nodes,
 * nothing is routed. `labelHeight` is the height of a container's name, which the routes keep off, as in the layout.
 */
export function useEdgeRerouting(
    nodes: Node[],
    edges: Edge[],
    setEdges: React.Dispatch<React.SetStateAction<Edge[]>>,
    animating?: React.RefObject<unknown>,
    labelHeight?: number,
) {
    const rerouting = useRef<{ key: string; run: RerouteRun }>(undefined);
    useEffect(() => {
        const job = nodes.some((node) => node.dragging) || animating?.current !== undefined ? undefined : rerouteJob(nodes, edges, labelHeight);
        if (job && job.key === rerouting.current?.key) return;
        rerouting.current?.run.cancel();
        rerouting.current = undefined;
        if (!job) return;
        const current = { key: job.key, run: routeJob(job) };
        rerouting.current = current;
        current.run.routes
            .then((routes) => {
                if (rerouting.current === current) setEdges((shown) => withRoutes(shown, job, routes));
            })
            .catch((error: unknown) => {
                if (!(error instanceof RerouteCancelled)) console.error('Edge routing failed, so the moved edges stay curves:', error);
            });
    }, [nodes, edges, setEdges, animating, labelHeight]);
    useEffect(() => () => rerouting.current?.run.cancel(), []);
}
