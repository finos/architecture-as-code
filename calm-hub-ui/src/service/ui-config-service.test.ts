import { describe, it, expect } from 'vitest';
import axios from 'axios';
import { UiConfigService } from './ui-config-service.js';
import { UiConfig } from '../model/ui-config.js';
import { http, HttpResponse } from 'msw';
import { startMswServer } from '../test-support/msw-server.js';

const ax = axios.create();
const { server } = startMswServer();
const service = new UiConfigService(ax);


describe('UiConfigService', () => {
    it('returns the config from the endpoint', async () => {
        const config: UiConfig = {
            environment: { name: 'UAT', colour: 'warning' },
            identity: { name: 'alice' },
            items: [{ label: 'Support', url: 'https://support.example.com' }],
        };
        server.use(http.get('/api/calm/ui/config', () => HttpResponse.json(config)));

        await expect(service.getUiConfig()).resolves.toEqual(config);
    });

    it('returns an empty config when the body is not an object', async () => {
        server.use(http.get('/api/calm/ui/config', () => HttpResponse.text('')));

        await expect(service.getUiConfig()).resolves.toEqual({});
    });

    it('rejects when the request fails', async () => {
        server.use(http.get('/api/calm/ui/config', () => new HttpResponse(null, { status: 500 })));

        await expect(service.getUiConfig()).rejects.toThrow('Error fetching UI config:');
    });
});
