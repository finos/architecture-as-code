import { SchemaDirectory, validate, ValidationOutcome, initLogger } from '@finos/calm-shared';
import type { Logger } from '@finos/calm-shared';

function isJsonObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHttpUrl(value: string): boolean {
    return /^https?:\/\//i.test(value.trim());
}

function isAllowedPatternRef(ref: string): boolean {
    const trimmed = ref.trim();
    return trimmed.startsWith('#') || isHttpUrl(trimmed);
}

export function hasDisallowedPatternRef(value: unknown): boolean {
    if (Array.isArray(value)) {
        return value.some((item) => hasDisallowedPatternRef(item));
    }

    if (isJsonObject(value)) {
        return Object.entries(value).some(([key, val]) =>
            (key === '$ref' && typeof val === 'string' && !isAllowedPatternRef(val)) || hasDisallowedPatternRef(val)
        );
    }

    return false;
}

function hasNonArrayRelationships(architecture: Record<string, unknown>): boolean {
    return 'relationships' in architecture && !Array.isArray(architecture['relationships']);
}

function hasPattern(pattern: unknown): pattern is string {
    return typeof pattern === 'string' && pattern.trim() !== '';
}

/** Validates the body of a `/calm/validate` request. It runs in a worker thread, see ValidationPool. */
export class RequestValidator {
    private schemaDirectory: SchemaDirectory;
    private logger: Logger;
    private schemaLoadPromise: Promise<void> | null = null;

    constructor(schemaDirectory: SchemaDirectory, debug: boolean = false) {
        this.schemaDirectory = schemaDirectory;
        this.logger = initLogger(debug, 'calm-server');
    }

    private async ensureSchemasLoaded() {
        if (!this.schemaLoadPromise) {
            this.schemaLoadPromise = this.schemaDirectory.loadSchemas().catch((error) => {
                this.schemaLoadPromise = null;
                throw error;
            });
        }

        await this.schemaLoadPromise;
    }

    async validate(request: ValidationRequest): Promise<ValidationReply> {
        let architecture;
        try {
            architecture = JSON.parse(request.architecture);
        } catch (error) {
            this.logger.error('Invalid JSON format for architecture ' + error);
            return { status: 400, body: new ErrorResponse('Invalid JSON format for architecture') };
        }

        if (!isJsonObject(architecture)) {
            this.logger.error('Architecture is not a JSON object');
            return { status: 400, body: new ErrorResponse('The architecture must be a JSON object') };
        }

        if (hasNonArrayRelationships(architecture)) {
            this.logger.error('The "relationships" field in the architecture is not an array');
            return { status: 400, body: new ErrorResponse('The "relationships" field in the architecture must be an array') };
        }

        if (hasPattern(request.pattern)) {
            return this.validateAgainstPattern(architecture, request.pattern);
        }

        return this.validateAgainstSchema(architecture);
    }

    private async validateAgainstSchema(architecture: Record<string, unknown>): Promise<ValidationReply> {
        const schema = architecture['$schema'];
        if (typeof schema !== 'string') {
            return { status: 400, body: new ErrorResponse('The "$schema" field in the architecture is missing or is not a string') };
        }

        if (!isHttpUrl(schema)) {
            this.logger.error(`The "$schema" field is not an http(s) URL: ${schema}`);
            return { status: 400, body: new ErrorResponse('The "$schema" field in the architecture must be an absolute http(s) URL') };
        }

        try {
            await this.ensureSchemasLoaded();
        } catch (error) {
            this.logger.error('Failed to load schemas: ' + error);
            return { status: 500, body: new ErrorResponse('Failed to load schemas') };
        }
        let foundSchema;
        try {
            foundSchema = await this.schemaDirectory.getSchema(schema);
            if (!foundSchema) {
                this.logger.error('Schema with $id ' + schema + ' not found');
                return { status: 400, body: new ErrorResponse('The "$schema" field in the architecture references a schema that is not available to the server') };
            }
        } catch (err) {
            this.logger.error('Failed to load schema: ' + err);
            return { status: 500, body: new ErrorResponse('Failed to load schema: ' + err) };
        }
        try {
            const outcome = await validate(architecture, foundSchema, undefined, this.schemaDirectory, true);
            return { status: 201, body: outcome };
        } catch (error) {
            this.logger.error('Failed to validate architecture: ' + error);
            return { status: 500, body: new ErrorResponse('Failed to validate architecture') };
        }
    }

    private async validateAgainstPattern(architecture: Record<string, unknown>, patternRaw: string): Promise<ValidationReply> {
        let pattern;
        try {
            pattern = JSON.parse(patternRaw);
        } catch (error) {
            this.logger.error('Invalid JSON format for pattern ' + error);
            return { status: 400, body: new ErrorResponse('Invalid JSON format for pattern') };
        }

        if (!isJsonObject(pattern)) {
            this.logger.error('Pattern is not a JSON object');
            return { status: 400, body: new ErrorResponse('The pattern must be a JSON object') };
        }

        const schema = architecture['$schema'];
        if (typeof schema !== 'string') {
            return { status: 400, body: new ErrorResponse('The "$schema" field in the architecture is missing or is not a string') };
        }

        const patternId = pattern['$id'];
        if (typeof patternId !== 'string') {
            return { status: 400, body: new ErrorResponse('The "$id" field in the provided pattern is missing or is not a string') };
        }

        if (schema !== patternId) {
            this.logger.error(`The "$schema" field (${schema}) in the architecture does not match the "$id" field (${patternId}) in the pattern`);
            return { status: 400, body: new ErrorResponse(`The "$schema" field (${schema}) in the architecture does not match the "$id" field (${patternId}) in the pattern`) };
        }

        if (hasDisallowedPatternRef(pattern)) {

            this.logger.error('Pattern contains a disallowed $ref');
            return { status: 400, body: new ErrorResponse(
                'The provided pattern contains a "$ref" to a non-permitted location. '
                + 'Only local fragment references (e.g. "#/defs/...") and absolute http(s) URLs to approved hosts are allowed.'
            ) };
        }
        try {
            await this.ensureSchemasLoaded();
        } catch (error) {
            this.logger.error('Failed to load schemas: ' + error);
            return { status: 500, body: new ErrorResponse('Failed to load schemas') };
        }

        try {
            const outcome = await validate(architecture, pattern, undefined, this.schemaDirectory, true);
            return { status: 201, body: outcome };
        } catch (error) {
            this.logger.error('Failed to validate architecture against pattern: ' + error);
            return { status: 500, body: new ErrorResponse('Failed to validate architecture against pattern') };
        }
    }
}

export class ErrorResponse {
    error: string;
    constructor(error: string) {
        this.error = error;
    }
}

export interface ValidationRequest {
    architecture: string;
    pattern?: string;
}

export interface ValidationReply {
    status: number;
    body: ValidationOutcome | ErrorResponse;
}
