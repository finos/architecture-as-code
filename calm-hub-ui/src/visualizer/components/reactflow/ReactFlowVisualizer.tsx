import { ArchitectureGraph } from './ArchitectureGraph.js';
import type { ReactFlowVisualizerProps } from '../../contracts/visualizer-contracts.js';

/**
 * ReactFlow-based visualizer component
 * Replaces the Cytoscape-based VisualizerContainer
 */
export function ReactFlowVisualizer({
  calmData,
  onNodeClick,
  onEdgeClick,
  onBackgroundClick,
  selectedElement,
  viewportKey,
  defaultLayout,
  layoutEpoch,
  onPositionsChange,
}: ReactFlowVisualizerProps) {
  const handleBackgroundClick = (event: React.MouseEvent) => {
    // Only trigger if clicking the background (not a node or edge)
    if ((event.target as HTMLElement).classList.contains('react-flow__pane')) {
      onBackgroundClick?.();
    }
  };

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: '100%',
      }}
      data-testid="reactflow-visualizer"
      onClick={handleBackgroundClick}
    >
      <ArchitectureGraph
        jsonData={calmData}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        selectedElement={selectedElement}
        viewportKey={viewportKey}
        defaultLayout={defaultLayout}
        layoutEpoch={layoutEpoch}
        onPositionsChange={onPositionsChange}
      />
    </div>
  );
}
