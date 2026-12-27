import { findIdProblems } from '../../core/ids';
import { schemaErrors } from '../../core/validation';
import { useCanvasStore } from './canvas-store';

/**
 * The schema errors for which the canvas must not write `after`. Only a document that passes the
 * schema is protected. One that already fails takes every edit, also an edit that adds an error,
 * because a repair can need several steps.
 */
function newSchemaErrors(before: string | null, after: string): string[] {
    const { schemaOptions } = useCanvasStore.getState();
    const errors = (json: string) => {
        const arch = JSON.parse(json);
        const patternSchema = arch.$schema === schemaOptions.ref ? schemaOptions.patternSchema : undefined;
        return schemaErrors(arch, { patternSchema, localSchemas: schemaOptions.localSchemas });
    };
    try {
        // A blank file passes: what the canvas creates in it must also pass.
        if (before?.trim() && errors(before).length > 0) return [];
        return errors(after);
    } catch {
        // Never block an edit because the check itself failed.
        return [];
    }
}

/** The canvas never writes a missing or duplicate ID into a document that has none. */
function newIdErrors(before: string | null, after: string): string[] {
    const problems = (json: string) => findIdProblems(JSON.parse(json));
    try {
        if (before?.trim() && problems(before)) return [];
        const found = problems(after);
        if (!found) return [];
        return [
            ...(found.missing ? ['an item has no unique-id'] : []),
            ...found.invalid.map((id) => `duplicate unique-id "${id}"`),
        ];
    } catch {
        return [];
    }
}

/** Whether the canvas can write `after` over `before`. A refusal is shown to the user. */
export function acceptEdit(before: string | null, after: string): boolean {
    const errors = [...newIdErrors(before, after), ...newSchemaErrors(before, after)];
    useCanvasStore.setState({ rejectedEdit: errors.length > 0 ? errors : null });
    return errors.length === 0;
}
