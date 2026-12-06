import { memo, useState, type ReactNode } from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';
import {
    Shield,
    AlertTriangle,
    AlertCircle,
    User,
    Globe,
    Box,
    Cog,
    Database,
    Network,
    Users,
    Globe2,
    FileText,
    ZoomIn,
    ExternalLink,
    Info,
} from 'lucide-react';
import { extractId, extractNodeType, isNavigableArch, resolveDetailedArchitecture } from './utils/calmHelpers.js';
import { THEME, getNodeTypeColor, getRiskLevelColor } from './theme.js';
import type { RiskItem, MitigationItem, ControlItem } from '../../contracts/contracts.js';
import { useDiagramActions } from '../../context/DiagramActionsContext.js';
import { useElementEvaluation, useElementOverlays } from '../../context/DecoratorOverlayContext.js';
import { usableColor } from './utils/usableColor.js';
import { scalePx, useDiagramTextScale, type DiagramTextScaleStore } from '../../../theme/useDiagramTextScale.js';
import { usePresentationMode, type PresentationModeStore } from '../../../theme/usePresentationMode.js';
import { FindingText } from './FindingText.js';
import { OverlayBadge } from './overlay/OverlayBadge.js';
import { overlayOutline } from './overlay/overlayStyle.js';
import { viewKey, worstStatus } from '../../overlay/overlayEngine.js';
import { useDecisionOverlay } from '../../context/DecisionOverlayContext.js';
import { useDecorators } from '../../context/DecoratorsContext.js';
import { appliesToEveryVersion } from '../../../decorator-renderer/index.js';
import { decisionSummary } from './utils/decisionSummary.js';
import { DecisionCallout } from './DecisionCallout.js';

/**
 * Shared style for the hover-panel action buttons ("Show Details", "Explore
 * Architecture", "Open Architecture"): one filled `primary` and one bordered
 * `outline` variant. Inline styles (not classes) are the file's idiom — the
 * visualiser themes through JS tokens.
 */
function PanelButton({
  variant,
  onClick,
  children,
}: {
  variant: 'primary' | 'outline';
  onClick: () => void;
  children: ReactNode;
}) {
  const isPrimary = variant === 'primary';
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        padding: '8px 12px',
        fontSize: '12px',
        fontWeight: 500,
        borderRadius: '6px',
        background: isPrimary ? THEME.colors.accent : 'transparent',
        color: isPrimary ? '#ffffff' : THEME.colors.accent,
        border: isPrimary ? 'none' : `1px solid ${THEME.colors.accent}`,
        cursor: 'pointer',
        transition: 'opacity 0.2s',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.opacity = isPrimary ? '0.9' : '0.8';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.opacity = '1';
      }}
    >
      {children}
    </button>
  );
}

interface CustomNodeProps extends NodeProps {
  /** Injected for tests; defaults to the app-wide store. */
  presentationStore?: PresentationModeStore;
  /** Injected for tests; defaults to the app-wide store. */
  textScaleStore?: DiagramTextScaleStore;
}

function CustomNodeComponent({ id, data, selected, presentationStore, textScaleStore }: CustomNodeProps) {
  const [isHovered, setIsHovered] = useState(false);
  const { onNavigateToDetailedArch } = useDiagramActions();

  // Get callbacks from data
  const onShowDetails = data.onShowDetails;
  const onJumpToControl = data.onJumpToControl;

  const description = data.description || 'No description available';
  const nodeType = extractNodeType(data) || 'Unknown';
  const detailedArchitecture = data.details?.['detailed-architecture'];
  const archResolution = resolveDetailedArchitecture(detailedArchitecture);
  // 'invalid' (a same-host URL with a broken hub path) navigates in-app too: the
  // router lands it on the not-found view, which beats a new tab onto the
  // backend's raw 404.
  const isSameOriginArch = isNavigableArch(archResolution);
  const isExternalArch = archResolution.type === 'external';
  // A truthy ref that resolves to neither an in-app path nor an openable URL
  // (e.g. a bare filename). There is no drill-down action for it, so the header
  // indicator is suppressed and the hover panel surfaces the raw value instead.
  const isUnknownArch = !!detailedArchitecture && archResolution.type === 'unknown';
  const archPath = isSameOriginArch ? archResolution.path : undefined;

    // Extract standard-node-style colors from metadata (if present)
    // Only a non-empty string is a usable CSS colour; anything else is ignored.
    const rawBlockStyle = data.metadata?.['standard-node-style'] as { background?: unknown; text?: unknown } | undefined;
    const blockBackground = usableColor(rawBlockStyle?.background);
    const blockText = usableColor(rawBlockStyle?.text);

    // Extract AIGF data (if present in node metadata)
    const aigf = data.metadata?.aigf;
    const riskLevel = aigf?.['risk-level'] || null;
    const risks: (string | RiskItem)[] = aigf?.risks || [];
    const mitigations: (string | MitigationItem)[] = aigf?.mitigations || [];

    const riskCount = risks.length;
    const mitigationCount = mitigations.length;

    // Extract controls from node (CALM spec compliant)
    const nodeControls: Record<string, ControlItem> = data.controls || {};
    const controlEntries = Object.entries(nodeControls);
    const controlCount = controlEntries.length;

    // Presentation mode: a wider node and larger text, legible on a projector.
    const { presenting } = usePresentationMode(presentationStore);
    const { scale } = useDiagramTextScale(textScaleStore);
    const base = presenting
        ? { width: '320px', padding: '20px', text: 24, icon: 24, zoomIcon: 26, badgeText: 18, badgeIcon: 18, badgePadding: '3px 8px' }
        : { width: '220px', padding: '16px', text: 14, icon: 16, zoomIcon: 20, badgeText: 12, badgeIcon: 12, badgePadding: '2px 6px' };
    const size = {
        ...base,
        text: scalePx(base.text, scale),
        icon: scalePx(base.icon, scale),
        zoomIcon: scalePx(base.zoomIcon, scale),
        badgeText: scalePx(base.badgeText, scale),
        badgeIcon: scalePx(base.badgeIcon, scale),
    };
    const badgesBelow = presenting || scale > 1;
    const overlays = useElementOverlays(data['unique-id']);
    const outline = overlayOutline(worstStatus(overlays.map(({ overlay }) => overlay.status)));
    const evaluation = useElementEvaluation(data['unique-id']);
    const { architectureTarget } = useDecorators();
    const { showDecisions, subjectLabels } = useDecisionOverlay();
    const summary = showDecisions && evaluation
        ? decisionSummary(evaluation, { elementId: data['unique-id'], subjectLabel: (id) => subjectLabels.get(id) })
        : undefined;

  // Get icon and color for node type
  const getNodeTypeStyle = () => {
    const color = getNodeTypeColor(nodeType);
    switch (nodeType.toLowerCase()) {
      case 'actor':
        return { icon: User, color, label: 'Actor' };
      case 'ecosystem':
        return { icon: Globe, color, label: 'Ecosystem' };
      case 'system':
        return { icon: Box, color, label: 'System' };
      case 'service':
        return { icon: Cog, color, label: 'Service' };
      case 'database':
      case 'datastore':
      case 'data-store':
        return { icon: Database, color, label: 'Database' };
      case 'network':
        return { icon: Network, color, label: 'Network' };
      case 'ldap':
        return { icon: Users, color, label: 'LDAP' };
      case 'webclient':
        return { icon: Globe2, color, label: 'Web Client' };
      case 'data-asset':
        return { icon: FileText, color, label: 'Data Asset' };
      case 'interface':
        return { icon: Network, color, label: 'Interface' };
      case 'external-service':
        return { icon: Globe2, color, label: 'External Service' };
      default:
        return { icon: Box, color: THEME.colors.muted, label: nodeType };
    }
  };

  const nodeTypeStyle = getNodeTypeStyle();
  const NodeIcon = nodeTypeStyle.icon;

  // Determine border color based on risk level (or node type if no risk)
  const getBorderColor = () => {
    if (riskLevel) {
      return getRiskLevelColor(riskLevel);
    }
    return nodeTypeStyle.color;
  };

  const borderColor = getBorderColor();
  // The AIGF risk colour outranks the block style so a risky node stays flagged
  const lineColor = outline ?? (riskLevel ? borderColor : (blockBackground ?? borderColor));

  return (
    <div
      data-testid="custom-node"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        // Fixed width so hover expansion doesn't affect ReactFlow layout/parent bounds
        width: size.width,
        position: 'relative',
      }}
    >
      {/* Base node - always visible, fixed size */}
      <div
        style={{
          background: blockBackground ?? THEME.colors.card,
          border: `${outline ? 3 : 2}px solid ${lineColor}`,
          borderRadius: '12px',
          padding: size.padding,
          width: '100%',
          color: blockText ?? THEME.colors.foreground,
          fontSize: size.text,
          fontWeight: 500,
          // A ring, not a thicker border, so that selecting a card does not change its size and the layout.
          boxShadow: [selected && `0 0 0 3px ${lineColor}`, isHovered ? THEME.shadows.lg : THEME.shadows.sm].filter(Boolean).join(', '),
          transition: 'box-shadow 0.3s ease-in-out',
        }}
      >
      {/* Hidden handles to satisfy React Flow; floating edge computes actual attachment */}
      <Handle type="source" position={Position.Right} id="source" style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Left} id="target" style={{ opacity: 0 }} />

      {/* Larger text puts the badges below the label: it leaves no space next to it. */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', flexWrap: badgesBelow ? 'wrap' : undefined }}>
        <div style={{ fontWeight: 600, marginBottom: '4px', flex: badgesBelow ? '1 0 100%' : 1, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <NodeIcon style={{ width: size.icon, height: size.icon, flexShrink: 0, color: nodeTypeStyle.color }} />
          {/* The node width is fixed, so a long word at a larger size must break. */}
          <span style={{ overflowWrap: scale > 1 ? 'anywhere' : undefined }}>{data.label}</span>
          {detailedArchitecture && !isUnknownArch && (
            <div title="Has detailed architecture">
              <ZoomIn style={{ width: size.zoomIcon, height: size.zoomIcon, flexShrink: 0, color: THEME.colors.accentText }} />
            </div>
          )}
        </div>
        {(riskCount > 0 || mitigationCount > 0 || controlCount > 0 || overlays.length > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '4px', alignItems: 'center' }}>
            {overlays.map((shown) => <OverlayBadge key={viewKey(shown.view)} shown={shown} presenting={presenting} scale={scale} />)}
            {riskCount > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '2px',
                  padding: size.badgePadding,
                  borderRadius: '4px',
                  fontSize: size.badgeText,
                  fontWeight: 500,
                  background: `${borderColor}20`,
                  color: borderColor,
                }}
              >
                <AlertCircle style={{ width: size.badgeIcon, height: size.badgeIcon }} />
                <span>{riskCount}</span>
              </div>
            )}
            {mitigationCount > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '2px',
                  padding: size.badgePadding,
                  borderRadius: '4px',
                  fontSize: size.badgeText,
                  fontWeight: 500,
                  background: `${THEME.colors.success}20`,
                  color: THEME.colors.success,
                }}
              >
                <Shield style={{ width: size.badgeIcon, height: size.badgeIcon }} />
                <span>{mitigationCount}</span>
              </div>
            )}
            {controlCount > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '2px',
                  padding: size.badgePadding,
                  borderRadius: '4px',
                  fontSize: size.badgeText,
                  fontWeight: 500,
                  background: `${THEME.colors.accent}20`,
                  color: THEME.colors.accentText,
                }}
              >
                <Shield style={{ width: size.badgeIcon, height: size.badgeIcon }} />
                <span>{controlCount}</span>
              </div>
            )}
          </div>
        )}
      </div>
      </div>

      {summary && <DecisionCallout nodeId={id} summary={summary} presenting={presenting} scale={scale} />}

      {/* Hover details panel - absolutely positioned to float over other elements */}
      {isHovered && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            marginTop: '4px',
            minWidth: '300px',
            background: THEME.colors.card,
            border: `2px solid ${borderColor}`,
            borderRadius: '12px',
            padding: '16px',
            boxShadow: THEME.shadows.lg,
            zIndex: 1000,
          }}
        >
          <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px' }}>
            <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Type:</div>
            <div style={{ fontSize: '12px', fontWeight: 500, color: THEME.colors.accentText }}>{nodeType}</div>
          </div>
          {riskLevel && (
            <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px' }}>
              <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Risk Level:</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <AlertTriangle style={{ width: '12px', height: '12px', color: borderColor }} />
                <span style={{ fontSize: '12px', fontWeight: 500, textTransform: 'uppercase', color: borderColor }}>
                  {riskLevel}
                </span>
              </div>
            </div>
          )}
          {riskCount > 0 && (
            <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px' }}>
              <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Risks:</div>
              <div style={{ fontSize: '12px', color: THEME.colors.foreground }}>
                {risks.map((risk, idx) => (
                  <div key={idx} style={{ marginBottom: '4px' }}>
                    {typeof risk === 'string' ? risk : (risk.name || risk.id || JSON.stringify(risk))}
                  </div>
                ))}
              </div>
            </div>
          )}
          {mitigationCount > 0 && (
            <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px' }}>
              <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Mitigations:</div>
              <div style={{ fontSize: '12px', color: THEME.colors.foreground }}>
                {mitigations.map((mitigation, idx) => (
                  <div key={idx} style={{ marginBottom: '4px' }}>
                    {typeof mitigation === 'string' ? mitigation : (mitigation.name || mitigation.id || JSON.stringify(mitigation))}
                  </div>
                ))}
              </div>
            </div>
          )}
          {controlCount > 0 && (
            <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px' }}>
              <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Controls:</div>
              <div style={{ fontSize: '12px', color: THEME.colors.foreground }}>
                {controlEntries.map(([controlId, control], idx) => {
                  const nodeId = extractId(data);
                  const controlKey = `${nodeId}/${controlId}`;

                  return (
                    <div
                      key={idx}
                      style={{
                        marginBottom: '4px',
                        padding: '6px',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        transition: 'background 0.2s',
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onJumpToControl) {
                          onJumpToControl(controlKey);
                        }
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = `${THEME.colors.accent}10`;
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent';
                      }}
                      title="Click to jump to control definition"
                    >
                      <div style={{ fontWeight: 500, color: THEME.colors.accentText }}>{controlId}</div>
                      {control.description && (
                        <div style={{ color: THEME.colors.muted, marginLeft: '8px' }}>{control.description}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {evaluation && (
            <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px' }}>
              <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Latest control evaluations:</div>
              {evaluation.latest.map((d, index) => {
                const notMet = d.data.status === 'not-met';
                const controlId = d.data.control['control-id'];
                const finding = notMet ? d.data.findings?.[0] : undefined;
                return (
                  <div key={`${d.uniqueId}-${index}`} style={{ fontSize: '12px', marginBottom: '6px' }}>
                    <div>
                      <span aria-hidden="true" style={{ fontWeight: 600, color: notMet ? THEME.colors.errorText : THEME.colors.successText }}>
                        {notMet ? '✗' : '✓'}
                      </span>{' '}
                      {controlId && <span style={{ fontWeight: 600, color: THEME.colors.foreground }}>{controlId}</span>}
                      {controlId && ' '}
                      <span style={controlId ? { color: THEME.colors.muted } : { fontWeight: 600, color: THEME.colors.foreground }}>
                        {d.data.control['unique-id']}
                      </span>
                      {appliesToEveryVersion(d, architectureTarget) && (
                        <span style={{ color: THEME.colors.muted }}> · All versions</span>
                      )}
                    </div>
                    {finding && (
                      <div data-testid="evaluation-finding" style={{ color: THEME.colors.foreground, marginLeft: '14px' }}>
                        <FindingText finding={finding} elementId={data['unique-id']} />
                      </div>
                    )}
                    {d.data.actors?.approver && (
                      <div style={{ color: THEME.colors.muted, marginLeft: '14px' }}>approved by {d.data.actors.approver}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px' }}>
            <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Description:</div>
            <div style={{ fontSize: '12px', color: THEME.colors.foreground, lineHeight: 1.5 }}>{description}</div>
          </div>
          {isUnknownArch && (
            <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px' }}>
              <div style={{ fontSize: '12px', color: THEME.colors.muted, marginBottom: '4px' }}>Detailed Architecture:</div>
              <div style={{ fontSize: '12px', fontFamily: 'monospace', color: THEME.colors.foreground, wordBreak: 'break-all' }}>
                {detailedArchitecture}
              </div>
            </div>
          )}
          {(onShowDetails || isExternalArch || (isSameOriginArch && onNavigateToDetailedArch)) && (
            <div style={{ borderTop: `1px solid ${THEME.colors.border}`, paddingTop: '8px', marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {onShowDetails && (
                <PanelButton variant="primary" onClick={() => onShowDetails(data)}>
                  <Info style={{ width: '14px', height: '14px' }} />
                  Show Details
                </PanelButton>
              )}
              {isSameOriginArch && onNavigateToDetailedArch && (
                <PanelButton variant="outline" onClick={() => onNavigateToDetailedArch(archPath!)}>
                  <ZoomIn style={{ width: '14px', height: '14px' }} />
                  Explore Architecture
                </PanelButton>
              )}
              {isExternalArch && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <PanelButton
                    variant="outline"
                    onClick={() => window.open(detailedArchitecture, '_blank', 'noopener,noreferrer')}
                  >
                    <ExternalLink style={{ width: '14px', height: '14px' }} />
                    Open Architecture
                  </PanelButton>
                  <div style={{ fontSize: '11px', color: THEME.colors.muted, textAlign: 'center' }}>
                    External resource — may require authentication
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const CustomNode = memo(CustomNodeComponent);
