import type { CalmTemplateTransformer } from '@finos/calm-shared';

export default class BasicTransformer implements CalmTemplateTransformer {
    registerTemplateHelpers(): Record<string, (...args: unknown[]) => unknown> {
        return {};
    }

    getTransformedModel(rawJson: { originalJson: unknown }): { document: unknown } {
        return {
            document: rawJson.originalJson
        };
    }
}
