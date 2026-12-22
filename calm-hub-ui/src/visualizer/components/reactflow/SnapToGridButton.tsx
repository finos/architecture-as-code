import { ControlButton } from '@xyflow/react';
import { Magnet } from 'lucide-react';
import { THEME } from './theme.js';
import { colors } from '../../../theme/colors.js';

interface SnapToGridButtonProps {
    snapToGrid: boolean;
    onToggle: () => void;
}

export function SnapToGridButton({ snapToGrid, onToggle }: SnapToGridButtonProps) {
    return (
        <ControlButton onClick={onToggle} title="Snap to grid" aria-label="Snap to grid" aria-pressed={snapToGrid}>
            <Magnet size={14} color={snapToGrid ? colors.redesign.primaryText : THEME.colors.muted} />
        </ControlButton>
    );
}
