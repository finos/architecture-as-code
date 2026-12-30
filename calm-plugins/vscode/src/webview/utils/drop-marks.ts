import type { Node } from 'reactflow';
import type { DropPlan } from './drag-drop';

export type DropRefusal = { kind: 'cycle' | 'decision'; reason: string };

/** The class of each node that shows what a drop would do, and the cursor. */
export interface DropMarks {
    marks: Record<string, string>;
    cursor?: 'deployed-in' | 'composed-of' | 'refused';
}

export function dropMarks(plan: DropPlan, refusal: DropRefusal | undefined, nodes: Node[]): DropMarks {
    const sources = nodes.filter((n) => plan.leaving.includes(n.id)).map((n) => n.parentId!);
    if (refusal) {
        const at = plan.target?.id ?? sources[0];
        return { marks: at ? { [at]: `calm-drop-refused-${refusal.kind}` } : {}, cursor: 'refused' };
    }
    const marks: Record<string, string> = Object.fromEntries(sources.map((id) => [id, 'calm-drop-leave']));
    if (!plan.target || plan.joining.length === 0) return { marks };
    marks[plan.target.id] = `calm-drop-target-${plan.type}`;
    return { marks, cursor: plan.type };
}
