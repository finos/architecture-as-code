export { formatFieldName } from '../../../utils/format-utils.js';

export interface AigfData {
    'risk-level'?: string;
    risks?: (string | import('../../contracts/contracts.js').RiskItem)[];
    mitigations?: (string | import('../../contracts/contracts.js').MitigationItem)[];
}

export function extractAigf(metadata: unknown): AigfData | undefined {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined;
    return (metadata as Record<string, unknown>).aigf as AigfData | undefined;
}

export function getExtraProperties(data: Record<string, unknown>, knownFields: Set<string>): [string, unknown][] {
    return Object.entries(data).filter(([key]) => !knownFields.has(key));
}
