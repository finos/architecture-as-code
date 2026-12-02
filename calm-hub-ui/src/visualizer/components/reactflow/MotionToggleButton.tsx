import { ControlButton } from '@xyflow/react';
import { Pause, Play } from 'lucide-react';
import { THEME } from './theme.js';
import { colors } from '../../../theme/colors.js';
import { useMotion, type MotionStore } from '../../../theme/useMotion.js';

interface MotionToggleButtonProps {
    /** Injected for tests; defaults to the app-wide store. */
    store?: MotionStore;
    /** Set by a diagram that decides its own motion, such as a large diagram that starts paused. */
    paused?: boolean;
    onToggle?: () => void;
}

/** Pauses diagram animation. Animated edges repaint every frame, which can overload remote desktops. */
export function MotionToggleButton({ store, paused: diagramPaused, onToggle }: MotionToggleButtonProps) {
    const { motion, toggleMotion } = useMotion(store);
    const paused = diagramPaused ?? motion === 'reduced';
    const label = paused ? 'Resume animation' : 'Pause animation';
    const Icon = paused ? Play : Pause;

    return (
        <ControlButton onClick={onToggle ?? toggleMotion} title={label} aria-label={label} aria-pressed={paused}>
            <Icon size={14} color={paused ? colors.redesign.primaryText : THEME.colors.muted} />
        </ControlButton>
    );
}
