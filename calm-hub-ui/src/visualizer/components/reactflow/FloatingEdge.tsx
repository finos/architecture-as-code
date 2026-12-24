import { memo, useState, useCallback, useEffect, useId, useRef } from 'react';
import { EdgeProps, getBezierPath, getSmoothStepPath, getStraightPath, EdgeLabelRenderer, useStore } from '@xyflow/react';
import { getEdgeParams, sameNodeGeometry } from './utils/floatingEdges.js';
import { relationshipStyle } from './utils/styleMetadata.js';
import { nodeGeometry, type NodeGeometrySource } from './utils/nodeGeometry.js';
import { THEME } from './theme.js';
import { EdgeBadge, EdgeTooltip, getBadgeStyle } from './edge-components/index.js';
import type { EdgeData } from '../../contracts/contracts.js';
import type { EdgeRoute } from '../../contracts/edge-contracts.js';
import { usePresentationMode, type PresentationModeStore } from '../../../theme/usePresentationMode.js';
import { scalePx, useDiagramTextScale, type DiagramTextScaleStore } from '../../../theme/useDiagramTextScale.js';
import { calloutRects, calloutShift, coveredNodeTop } from './utils/labelPlacement.js';
import { useElementEvaluation, useElementOverlays } from '../../context/DecoratorOverlayContext.js';
import { OverlayEdgeBadge } from './overlay/OverlayBadge.js';
import { overlayOutline } from './overlay/overlayStyle.js';
import { viewKey, worstStatus } from '../../overlay/overlayEngine.js';
import { useDecisionOverlay } from '../../context/DecisionOverlayContext.js';
import { useElementSize } from './hooks/useElementSize.js';
import { useExporting } from './utils/diagramExport.js';

/**
 * The automatic layout leaves no room for edge labels, so a routed edge shows its label on hover, when selected, or
 * from this zoom, the largest that a fit gives. A small diagram then shows its labels; a larger one shows them when the
 * viewer zooms in past its fit.
 */
export const ROUTED_LABEL_ZOOM = 1.2;

interface FloatingEdgeProps extends EdgeProps<EdgeData> {
    /** Injected for tests; defaults to the app-wide store. */
    presentationStore?: PresentationModeStore;
    /** Injected for tests; defaults to the app-wide store. */
    textScaleStore?: DiagramTextScaleStore;
}

function FloatingEdgeComponent({
    id,
    source,
    target,
    style = {},
    markerEnd,
    markerStart,
    data,
    selected,
    presentationStore,
    textScaleStore,
}: FloatingEdgeProps) {
    const [isHovered, setIsHovered] = useState(false);
    const uid = useId().replace(/[^A-Za-z0-9_-]/g, '');
    const [lineHovered, setLineHovered] = useState(false);
    const direction = data?.direction;
    // A merged edge of a folded container stands for all its relationships.
    const ids = (data?.relationshipIds as string[] | undefined) ?? data?.['unique-id'];
    const overlays = useElementOverlays(ids);
    // Only views that need attention mark an edge: see OverlayEdgeBadge.
    const flagged = overlays.filter(({ overlay }) => overlayOutline(overlay.status));
    const outline = overlayOutline(worstStatus(flagged.map(({ overlay }) => overlay.status)));
    const evaluation = useElementEvaluation(ids);

    // reactflow gives every node a new object on each node change, for example the z-index change on a hover. Only
    // the geometry is compared, so such a change does not render every edge again.
    const sourceNode = useStore(useCallback((store) => store.nodeLookup.get(source), [source]), sameNodeGeometry);
    const targetNode = useStore(useCallback((store) => store.nodeLookup.get(target), [target]), sameNodeGeometry);
    const { presenting } = usePresentationMode(presentationStore);
    const { scale } = useDiagramTextScale(textScaleStore);
    const route = data?.route;
    const path = sourceNode && targetNode
        ? (route && getRoutedEdgePath(route, sourceNode, targetNode))
            ?? getFloatingEdgePath(sourceNode, targetNode, direction, relationshipStyle(data?.metadata).routing)
        : undefined;
    const zoomedIn = useStore((store) => store.transform[2] >= ROUTED_LABEL_ZOOM);
    const exporting = useExporting(useStore((store) => store.domNode));

    // The larger presentation label would hide a node it falls on, for example when the edge goes behind that node,
    // so the label moves to just above that node. The hit test is in the selector: it gives a number, which a hover
    // does not change.
    const hitX = presenting ? path?.labelX : undefined;
    const hitY = presenting ? path?.labelY : undefined;
    const coveredTop = useStore(useCallback(
        (store) => (hitX === undefined || hitY === undefined
            ? undefined
            : coveredNodeTop(store.nodeLookup.values(), hitX, hitY, [source, target])),
        [hitX, hitY, source, target],
    ));

    // In presentation mode the decision callouts below nodes are large enough to cover an edge label, which then moves
    // down to clear them. A label already moved above a node it would cover stays there. Like the hit test, the shift
    // is calculated in the selector from the label's own position, so it changes only when a node or a callout does.
    const { showDecisions, calloutSizes } = useDecisionOverlay();
    const shiftForCallouts = presenting && showDecisions && coveredTop === undefined;
    const [labelElement, setLabelElement] = useState<HTMLDivElement | null>(null);
    const labelSize = useElementSize(labelElement);
    const labelBox = useRef<HTMLDivElement | null>(null);
    // Held in state only while it can move, as holding it renders the edge again.
    const labelRef = useCallback((element: HTMLDivElement | null) => {
        labelBox.current = element;
        if (shiftForCallouts) setLabelElement(element);
    }, [shiftForCallouts]);
    // The badge details are a React child of the label, so React sends the label no mouseleave when they close
    // under the pointer. The hover ends at the next pointer move outside the label.
    useEffect(() => {
        if (!isHovered) return;
        const onOver = (event: PointerEvent) => {
            if (!labelBox.current?.contains(event.target as Node)) setIsHovered(false);
        };
        document.addEventListener('pointerover', onOver);
        return () => document.removeEventListener('pointerover', onOver);
    }, [isHovered]);
    const labelShift = useStore(useCallback(
        (store) => (!shiftForCallouts || hitX === undefined || hitY === undefined || !labelSize
            ? 0
            : calloutShift(
                { x: hitX - labelSize.width / 2, y: hitY - labelSize.height / 2, ...labelSize },
                calloutRects(store.nodeLookup.values(), calloutSizes),
            )),
        [shiftForCallouts, hitX, hitY, labelSize, calloutSizes],
    ));

    if (!path) {
        return null;
    }

    const { edgePath, labelX, labelY } = path;
    const labelTransform = coveredTop === undefined
        ? `translate(-50%, -50%) translate(${labelX}px,${labelY + labelShift}px)`
        : `translate(-50%, -100%) translate(${labelX}px,${coveredTop - 8}px)`;

    // Extract edge data
    const description = data?.description || '';
    const protocol = data?.protocol || '';
    const flowTransitions = data?.flowTransitions || [];
    const edgeControls = data?.controls || {};

    // Extract AIGF data
    const aigf = data?.metadata?.aigf;
    const controlsApplied = aigf?.['controls-applied'] || [];
    const mitigations = aigf?.mitigations || [];
    const risks = aigf?.risks || [];

    const labelShown = !route || selected || lineHovered || isHovered || zoomedIn || exporting;
    const labelText = description || protocol || '';
    const edgeLabel = labelShown ? labelText : '';
    const isFlowActive = !!data?.flowActive;
    const flowOpacity = style.opacity ?? 1;

    // An edge can carry flow/AIGF metadata with no description or protocol text at all -
    // the badge is the only signal that metadata exists, independent of edgeLabel.
    const hasFlowInfo = flowTransitions.length > 0;
    const hasAIGF = controlsApplied.length > 0 || mitigations.length > 0 || risks.length > 0;
    const badgeStyle = getBadgeStyle(hasFlowInfo);
    const hasBadge = hasFlowInfo || hasAIGF || flagged.length > 0;
    const hasIndicator = Boolean(edgeLabel) || hasBadge;
    // A hidden label keeps its space beside a badge, so the badge does not move away from the pointer when the label shows.
    const keepLabelSpace = Boolean(labelText) && hasBadge;
    const pathStyle = {
        ...style,
        ...(outline && { stroke: outline, strokeWidth: 3.5 }),
        // Solid as well as thicker: a thick dashed line reads as a row of dots among the other dashed lines.
        ...(selected && { strokeWidth: SELECTED_STROKE_WIDTH, strokeDasharray: 'none', animation: 'none' }),
    };
    // A flagged relationship's arrowheads take its colour, and a selected one's keep their size on the thicker line.
    // The shared markers are coloured per edge type and grow with the line, so such an edge draws its own, with an id
    // unique to the edge, and points only the ends that already had one at it.
    const ownMarkerColor = outline ?? (selected ? style.stroke : undefined);
    // Unique in the document, as two diagrams on one page, such as the diff view, can have edges with the same id.
    const ownMarkerId = `overlay-arrow-${uid}-${id}`;
    const ownMarker = `url(#${ownMarkerId})`;
    // ReactFlow passes an end with no marker as an empty reference, url('#'), which is truthy but draws nothing.
    const endMarker = referencedMarker(markerEnd);
    const startMarker = referencedMarker(markerStart);
    const pathMarkerEnd = ownMarkerColor && endMarker ? ownMarker : endMarker;
    const pathMarkerStart = ownMarkerColor && startMarker ? ownMarker : startMarker;
    // The decision overlay says what a not-met relationship requires, beside its badge.
    const requirement = showDecisions && evaluation?.status === 'not-met'
        ? evaluation?.latest.find((d) => d.data.status === 'not-met' && d.data.findings?.length)?.data.findings?.[0]?.description
        : undefined;

    return (
        <>
            {ownMarkerColor && (endMarker || startMarker) && (
                <defs>
                    {/* ReactFlow's ArrowClosed geometry, sized in user space to match the 25-wide marker on a
                        2.5px edge, since this edge is drawn thicker. */}
                    <marker
                        id={ownMarkerId}
                        className="react-flow__arrowhead"
                        viewBox="-10 -10 20 20"
                        refX="0"
                        refY="0"
                        markerWidth="62.5"
                        markerHeight="62.5"
                        markerUnits="userSpaceOnUse"
                        orient="auto-start-reverse"
                    >
                        <polyline
                            points="-5,-4 0,0 -5,4 -5,-4"
                            // A style, as React Flow's stylesheet greys an arrowhead's stroke attribute.
                            style={{ fill: ownMarkerColor, stroke: ownMarkerColor }}
                            strokeWidth="1"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </marker>
                </defs>
            )}
            <path
                id={id}
                style={pathStyle}
                className="react-flow__edge-path"
                d={edgePath}
                markerEnd={pathMarkerEnd}
                markerStart={pathMarkerStart}
            />
            {route && (
                <path
                    d={edgePath}
                    className="react-flow__edge-interaction"
                    fill="none"
                    stroke="transparent"
                    strokeWidth={16}
                    onMouseEnter={() => setLineHovered(true)}
                    onMouseLeave={() => setLineHovered(false)}
                />
            )}
            {isFlowActive && (
                <path
                    d={edgePath}
                    className="flow-dash-overlay"
                    markerEnd={pathMarkerEnd}
                />
            )}
            {hasIndicator && (
                <EdgeLabelRenderer>
                    <div
                        ref={labelRef}
                        style={{
                            position: 'absolute',
                            transform: labelTransform,
                            pointerEvents: 'all',
                            zIndex: 1000,
                            opacity: flowOpacity,
                            transition: 'opacity 0.4s ease',
                            display: 'flex',
                            // Presentation mode stacks the badges and the label: together they are too wide for one line.
                            flexDirection: presenting ? 'column' : undefined,
                            alignItems: 'center',
                            gap: '4px',
                        }}
                        className="nodrag nopan"
                        onMouseEnter={() => setIsHovered(true)}
                        onMouseLeave={() => setIsHovered(false)}
                    >
                        {(hasFlowInfo || hasAIGF) && (
                            <EdgeBadge
                                hasFlowInfo={hasFlowInfo}
                                badgeStyle={badgeStyle}
                            />
                        )}
                        {flagged.map((shown) => <OverlayEdgeBadge key={viewKey(shown.view)} shown={shown} presenting={presenting} scale={scale} />)}
                        {requirement && (
                            <span
                                data-testid="edge-decision-finding"
                                style={{
                                    fontSize: scalePx(presenting ? 16 : 11, scale),
                                    fontWeight: 600,
                                    padding: presenting ? '3px 8px' : '2px 4px',
                                    borderRadius: '4px',
                                    background: THEME.colors.card,
                                    border: `1px solid ${THEME.colors.error}`,
                                    color: THEME.colors.foreground,
                                    maxWidth: scalePx(presenting ? 220 : 180, scale),
                                    textAlign: 'center',
                                }}
                            >
                                Requires: {requirement}
                            </span>
                        )}
                        {(edgeLabel || keepLabelSpace) && (
                            <span
                                data-testid="edge-label"
                                style={{
                                    visibility: edgeLabel ? undefined : 'hidden',
                                    fontSize: scalePx(presenting ? 16 : 10, scale),
                                    lineHeight: 1.25,
                                    padding: presenting ? '3px 8px' : '2px 4px',
                                    borderRadius: '4px',
                                    background: THEME.colors.card,
                                    border: `1px solid ${THEME.colors.border}`,
                                    color: THEME.colors.muted,
                                    maxWidth: scalePx(presenting ? 220 : 160, scale),
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    ...(presenting
                                        ? { whiteSpace: 'normal', textAlign: 'center', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }
                                        : { whiteSpace: 'nowrap', display: 'inline-block' }),
                                }}
                            >
                                {labelText}
                            </span>
                        )}
                    </div>

                    {isHovered && (
                        <EdgeTooltip
                            description={description}
                            protocol={protocol}
                            direction={direction}
                            flowTransitions={flowTransitions}
                            edgeControls={edgeControls}
                            controlsApplied={controlsApplied}
                            mitigations={mitigations}
                            risks={risks}
                            labelX={labelX}
                            labelY={labelY}
                        />
                    )}
                </EdgeLabelRenderer>
            )}
        </>
    );
}

export const FloatingEdge = memo(FloatingEdgeComponent);

function getFloatingEdgePath(
    sourceNode: NodeGeometrySource,
    targetNode: NodeGeometrySource,
    direction: EdgeData['direction'],
    routing: unknown,
) {
    // Every routing attaches at the node border nearest the other node. A native handle
    // position is fixed per handle, so it cannot do that.
    const { sx, sy, tx, ty, sourcePos, targetPos } = getEdgeParams(sourceNode, targetNode);

    // Calculate perpendicular offset for bidirectional edges
    const offset = direction ? 20 : 0;

    const { adjustedSourceX, adjustedSourceY, adjustedTargetX, adjustedTargetY } = calculateOffsetPositions(
        sx, sy, tx, ty, offset, direction
    );

    const pathParams = {
        sourceX: adjustedSourceX,
        sourceY: adjustedSourceY,
        sourcePosition: sourcePos,
        targetX: adjustedTargetX,
        targetY: adjustedTargetY,
        targetPosition: targetPos,
    };

    const [edgePath, labelX, labelY] =
        routing === 'straight' ? getStraightPath(pathParams) :
        routing === 'smoothstep' ? getSmoothStepPath(pathParams) :
        getBezierPath(pathParams);

    return { edgePath, labelX, labelY };
}

/**
 * The layout's route, moved with its ends when they moved together, as when their container is dragged. Undefined
 * when one end moved on its own: the edge is a floating curve until it is routed again. Each end of the route goes to the measured
 * border of its card, as the layout used an estimate of the card's size.
 */
export function getRoutedEdgePath(route: EdgeRoute, sourceNode: NodeGeometrySource, targetNode: NodeGeometrySource) {
    const source = nodeGeometry(sourceNode)!;
    const target = nodeGeometry(targetNode)!;
    if (!source.positionAbsolute || !target.positionAbsolute || route.points.length < 2) return undefined;
    const dx = source.positionAbsolute.x - route.source.x;
    const dy = source.positionAbsolute.y - route.source.y;
    if (Math.abs(target.positionAbsolute.x - route.target.x - dx) > 0.5 || Math.abs(target.positionAbsolute.y - route.target.y - dy) > 0.5) {
        return undefined;
    }
    const points = route.points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
    const toBorder = (point: { x: number; y: number }, laidOut: EdgeRoute['source'], width = laidOut.width, height = laidOut.height) => {
        if (Math.abs(point.y - dy - (laidOut.y + laidOut.height)) < 1) point.y = laidOut.y + dy + height;
        else if (Math.abs(point.x - dx - (laidOut.x + laidOut.width)) < 1) point.x = laidOut.x + dx + width;
    };
    toBorder(points[0], route.source, source.width, source.height);
    toBorder(points[points.length - 1], route.target, target.width, target.height);
    // A card drawn smaller than its laid-out box, as the shorter card of a node in a version comparison, can leave a
    // route's end beside the card. Such an edge draws its floating curve.
    const touches = (point: { x: number; y: number }, laidOut: EdgeRoute['source'], width = laidOut.width, height = laidOut.height) =>
        point.x >= laidOut.x + dx - 1 && point.x <= laidOut.x + dx + width + 1 && point.y >= laidOut.y + dy - 1 && point.y <= laidOut.y + dy + height + 1;
    if (!touches(points[0], route.source, source.width, source.height) || !touches(points[points.length - 1], route.target, target.width, target.height)) {
        return undefined;
    }
    const { x: labelX, y: labelY } = alongPath(points, 0.5);
    return { edgePath: roundedPath(points), labelX, labelY };
}

const CORNER_RADIUS = 8;

/** Twice the width of a relationship line, so a selected one stands out. */
const SELECTED_STROKE_WIDTH = 5;

/** A line through the points, with each corner rounded. */
function roundedPath(points: { x: number; y: number }[]): string {
    let d = `M ${points[0].x},${points[0].y}`;
    for (let i = 1; i < points.length - 1; i++) {
        const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
        const r = Math.min(CORNER_RADIUS, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
        const toward = (p: { x: number; y: number }) => {
            const length = Math.hypot(p.x - b.x, p.y - b.y) || 1;
            return { x: b.x + ((p.x - b.x) / length) * r, y: b.y + ((p.y - b.y) / length) * r };
        };
        const before = toward(a);
        const after = toward(c);
        d += ` L ${before.x},${before.y} Q ${b.x},${b.y} ${after.x},${after.y}`;
    }
    const last = points[points.length - 1];
    return `${d} L ${last.x},${last.y}`;
}

/** The point at a fraction of the length of a polyline. */
function alongPath(points: { x: number; y: number }[], fraction: number): { x: number; y: number } {
    const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i].x, point.y - points[i].y));
    let rest = lengths.reduce((sum, length) => sum + length, 0) * fraction;
    for (let i = 0; i < lengths.length; i++) {
        if (rest <= lengths[i] && lengths[i] > 0) {
            const t = rest / lengths[i];
            return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
        }
        rest -= lengths[i];
    }
    return points[points.length - 1];
}

/**
 * The marker reference for one end of the edge, or undefined when that end has none: ReactFlow
 * hands an unset marker to the edge as url('#').
 */
function referencedMarker(marker: string | undefined): string | undefined {
    if (!marker || /^url\(\s*['"]?#['"]?\s*\)$/.test(marker)) {
        return undefined;
    }
    return marker;
}

/**
 * Calculate offset positions for bidirectional edges
 */
function calculateOffsetPositions(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    offset: number,
    direction?: 'forward' | 'backward'
) {
    if (offset === 0) {
        return {
            adjustedSourceX: sx,
            adjustedSourceY: sy,
            adjustedTargetX: tx,
            adjustedTargetY: ty,
        };
    }

    const dx = tx - sx;
    const dy = ty - sy;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (length === 0) {
        return {
            adjustedSourceX: sx,
            adjustedSourceY: sy,
            adjustedTargetX: tx,
            adjustedTargetY: ty,
        };
    }

    // Perpendicular vector (rotate 90 degrees)
    const perpX = -dy / length;
    const perpY = dx / length;

    // Apply offset (backward edges go opposite direction)
    const offsetMultiplier = direction === 'backward' ? -1 : 1;

    return {
        adjustedSourceX: sx + perpX * offset * offsetMultiplier,
        adjustedSourceY: sy + perpY * offset * offsetMultiplier,
        adjustedTargetX: tx + perpX * offset * offsetMultiplier,
        adjustedTargetY: ty + perpY * offset * offsetMultiplier,
    };
}
