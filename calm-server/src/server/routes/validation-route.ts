import { initLogger } from '@finos/calm-shared';
import type { Logger } from '@finos/calm-shared';
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { ErrorResponse, RequestValidator, ValidationReply, ValidationRequest } from '../request-validator';
import { ValidationTimeoutError } from '../validation-pool';

export type Validator = Pick<RequestValidator, 'validate'>;

export class ValidationRouter {
    private validator: Validator;
    private logger: Logger;

    constructor(
        router: Router,
        validator: Validator,
        debug: boolean = false,
        rateLimitWindowMs: number = 900000, // 15 minutes
        rateLimitMaxRequests: number = 100
    ) {
        const limiter = rateLimit({
            windowMs: rateLimitWindowMs,
            max: rateLimitMaxRequests,
        });
        this.validator = validator;
        this.logger = initLogger(debug, 'calm-server');
        router.use(limiter);
        router.post('/', this.validate);
    }

    private validate = async (
        req: Request<Record<string, never>, ValidationReply['body'], Partial<Record<keyof ValidationRequest, unknown>> | undefined>,
        res: Response<ValidationReply['body']>
    ) => {
        const { architecture, pattern } = req.body ?? {};
        if (typeof architecture !== 'string') {
            this.logger.error('The "architecture" field in the request is missing or is not a string');
            return res.status(400).type('json').send(new ErrorResponse('Invalid JSON format for architecture'));
        }

        try {
            // Send only strings to the worker. Node cannot copy every other value, such as a deeply nested array.
            const { status, body } = await this.validator.validate({
                architecture,
                pattern: typeof pattern === 'string' ? pattern : undefined
            });
            return res.status(status).type('json').send(body);
        } catch (error) {
            this.logger.error('Failed to validate architecture: ' + error);
            if (error instanceof ValidationTimeoutError) {
                return res.status(503).type('json').send(new ErrorResponse(error.message));
            }
            return res.status(500).type('json').send(new ErrorResponse('Failed to validate architecture'));
        }
    };
}
