import type { RenderableDecorator } from './DecoratorCard.js';

/**
 * A decorator applies to every version when its target names the architecture on display with no version.
 * `architectureTarget` is that path, such as `/api/calm/namespaces/finos/architectures/42`.
 */
export function appliesToEveryVersion(decorator: RenderableDecorator, architectureTarget: string | undefined): boolean {
    return !!architectureTarget && Array.isArray(decorator.target) && decorator.target.includes(architectureTarget);
}
