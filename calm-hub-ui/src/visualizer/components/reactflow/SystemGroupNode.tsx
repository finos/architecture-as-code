import { memo, type MouseEvent } from 'react';
import { NodeProps, Handle, Position } from '@xyflow/react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { THEME } from './theme';
import { usePresentationMode, type PresentationModeStore } from '../../../theme/usePresentationMode.js';
import { scalePx, useDiagramTextScale, type DiagramTextScaleStore } from '../../../theme/useDiagramTextScale.js';
import { useElementEvaluation, useElementOverlays } from '../../context/DecoratorOverlayContext.js';
import { OverlayBadge } from './overlay/OverlayBadge.js';
import { overlayOutline } from './overlay/overlayStyle.js';
import { viewKey, worstStatus } from '../../overlay/overlayEngine.js';
import { useDecisionOverlay } from '../../context/DecisionOverlayContext.js';
import { decisionSummary } from './utils/decisionSummary.js';
import { DecisionCallout } from './DecisionCallout.js';
import type { FoldedData } from './utils/fold.js';

interface SystemGroupNodeProps extends NodeProps {
  /** Injected for tests; default to the app-wide stores. */
  textScaleStore?: DiagramTextScaleStore;
  presentationStore?: PresentationModeStore;
}

function SystemGroupNodeComponent({ id, data, selected, textScaleStore, presentationStore }: SystemGroupNodeProps) {
  const { presenting } = usePresentationMode(presentationStore);
  const { scale } = useDiagramTextScale(textScaleStore);
  // The children start 80px down. Above 1.5x the presentation label does not fit in that space.
  const labelScale = presenting ? Math.min(scale, 1.5) : scale;
  // A container's own controls, and those of the deployed-in and composed-of relationships it draws.
  const overlays = useElementOverlays(data['unique-id']);
  const outline = overlayOutline(worstStatus(overlays.map(({ overlay }) => overlay.status)));
  const evaluation = useElementEvaluation(data['unique-id']);
  const { showDecisions, subjectLabels } = useDecisionOverlay();
  const summary = showDecisions && evaluation
    ? decisionSummary(evaluation, { elementId: data['unique-id'], subjectLabel: (id) => subjectLabels.get(id) })
    : undefined;
  const folded = data.folded as FoldedData | undefined;
  const onToggleFold = data.onToggleFold as (() => void) | undefined;
  const toggle = (event: MouseEvent) => {
    event.stopPropagation();
    onToggleFold?.();
  };
  const action = folded ? `Open ${data.label}` : `Fold ${data.label}`;
  const foldButton = (
    <button
      type="button"
      className="nodrag"
      onClick={toggle}
      title={action}
      aria-label={action}
      aria-expanded={!folded}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '2px',
        padding: '0 6px',
        borderRadius: '4px',
        border: `1px solid ${THEME.colors.border}`,
        background: THEME.colors.background,
        color: THEME.colors.group.label,
        fontSize: 'inherit',
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {folded ? <ChevronDown size="1.1em" aria-hidden /> : <ChevronUp size="1.1em" aria-hidden />}
      {folded ? 'Open' : 'Fold'}
    </button>
  );
  return (
    <div
      style={{
        background: THEME.colors.group.background,
        border: outline ? `3px solid ${outline}` : `2px dashed ${THEME.colors.group.border}`,
        borderRadius: '12px',
        boxShadow: selected ? `0 0 0 3px ${outline ?? THEME.colors.group.border}` : undefined,
        padding: '24px',
        width: '100%',
        height: '100%',
        // An open container lets clicks through to its nodes. A folded one is a node itself.
        pointerEvents: folded ? 'auto' : 'none',
        transition: 'all 0.3s ease-in-out',
      }}
    >
      {/* Hidden handles to satisfy React Flow; floating edge computes actual attachment */}
      <Handle type="source" position={Position.Right} id="source" style={{ opacity: 0, pointerEvents: 'all' }} />
      <Handle type="target" position={Position.Left} id="target" style={{ opacity: 0, pointerEvents: 'all' }} />
      <div
        style={{
          position: 'absolute',
          top: '12px',
          left: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: presenting ? '6px 16px' : '4px 12px',
          borderRadius: '6px',
          fontWeight: 600,
          fontSize: scalePx(presenting ? 22 : 12, labelScale),
          background: THEME.colors.backgroundSecondary,
          color: THEME.colors.group.label,
          border: `1px solid ${THEME.colors.border}`,
          pointerEvents: 'auto', // Re-enable pointer events for the label so it's clickable
          ...((scale > 1 || folded) && { maxWidth: 'calc(100% - 32px)' }),
        }}
      >
        {/* A larger label that wraps would reach the children, and a folded one its count, so it keeps to one line. */}
        <span
          style={scale > 1 || folded ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } : undefined}
          title={scale > 1 || folded ? data.label : undefined}
        >
          {data.label}
        </span>
        {overlays.map((shown) => <OverlayBadge key={viewKey(shown.view)} shown={shown} presenting={presenting} scale={labelScale} />)}
        {onToggleFold && !folded && foldButton}
      </div>
      {folded && (
        <div
          style={{
            position: 'absolute',
            left: '16px',
            right: '16px',
            bottom: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: scalePx(presenting ? 18 : 12, labelScale),
            color: THEME.colors.group.label,
          }}
        >
          {folded.hidden === 1 ? '1 node inside' : `${folded.hidden} nodes inside`}
          {onToggleFold && foldButton}
        </div>
      )}
      {/* Below the container, as below a node, so the callout does not cover the nodes inside it. */}
      {summary && <DecisionCallout nodeId={id} summary={summary} presenting={presenting} scale={scale} width={presenting ? 320 : 220} />}
    </div>
  );
}

export const SystemGroupNode = memo(SystemGroupNodeComponent);
