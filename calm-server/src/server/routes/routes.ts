import { Router } from 'express';
import { ValidationRouter, Validator } from './validation-route';
import { HealthRouter } from './health-route';

const HEALTH_ROUTE_PATH = '/health';
const VALIDATE_ROUTE_PATH = '/calm/validate';

export class ServerRoutes {
    router: Router;

    constructor(
        validator: Validator,
        debug: boolean = false,
        rateLimitWindowMs: number = 900000, // 15 minutes
        rateLimitMaxRequests: number = 100
    ) {
        this.router = Router();
        const validateRouter = Router();
        this.router.use(VALIDATE_ROUTE_PATH, validateRouter);
        new ValidationRouter(validateRouter, validator, debug, rateLimitWindowMs, rateLimitMaxRequests);

        const healthRouter = Router();
        this.router.use(HEALTH_ROUTE_PATH, healthRouter);
        new HealthRouter(healthRouter);
    }
}
