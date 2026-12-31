import * as vscode from 'vscode';
import * as http from 'http';
import * as crypto from 'crypto';
import { HubClient, HubAuthConfig } from './hub-client';

/**
 * Authentication service that delegates the OIDC flow to CalmHub.
 * The plugin opens the Hub's /api/calm/auth/plugin-login in a browser,
 * the Hub handles OIDC, then redirects back to the plugin's localhost
 * callback with the token.
 */
export class HubAuthService {
    private token: string | undefined;
    private authConfig: HubAuthConfig | undefined;
    private readonly secretKey: string;
    private readonly stopping = new AbortController();

    constructor(
        private secrets: vscode.SecretStorage,
        private client: HubClient,
        hubUrl: string
    ) {
        const hash = crypto.createHash('sha256').update(hubUrl.trim().toLowerCase()).digest('hex').slice(0, 8);
        this.secretKey = `calm.hub.token.${hash}`;
    }

    async initialize(): Promise<void> {
        this.token = (await this.secrets.get(this.secretKey)) ?? undefined;
        if (this.token) {
            this.client.setAuthHeaders({ Authorization: `Bearer ${this.token}` });
        }
    }

    async discoverAndAuthenticate(): Promise<boolean> {
        this.authConfig = await this.client.getAuthConfig();
        if (this.stopping.signal.aborted) return false;

        if (!this.authConfig.authEnabled) {
            this.client.setAuthHeaders({});
            return true;
        }

        // If we have a stored token, try it
        if (this.token) {
            this.client.setAuthHeaders({
                Authorization: `Bearer ${this.token}`,
            });
            try {
                await this.client.getNamespaces();
                return true;
            } catch (err: unknown) {
                const status = (err as { status?: number })?.status;
                if (status !== 401 && status !== 403) throw err;
            }
        }

        // Delegate authentication entirely to the Hub
        const token = await this.loginViaHub();
        if (token) {
            this.token = token;
            await this.secrets.store(this.secretKey, token);
            this.client.setAuthHeaders({ Authorization: `Bearer ${token}` });
            return true;
        }

        return false;
    }

    /** Ends a sign-in, so that it asks the Hub for nothing more and saves no token. */
    stop(): void {
        this.stopping.abort();
    }

    async signOut(): Promise<void> {
        this.stop();
        this.token = undefined;
        this.authConfig = undefined;
        await this.secrets.delete(this.secretKey);
        this.client.setAuthHeaders({});
    }

    get isAuthenticated(): boolean {
        return (
            this.authConfig !== undefined &&
            (!this.authConfig.authEnabled || !!this.token)
        );
    }

    private async loginViaHub(): Promise<string | undefined> {
        const port = await this.findFreePort();
        const { signal } = this.stopping;
        if (signal.aborted) return undefined;
        const nonce = crypto.randomBytes(16).toString('hex');

        const hubBaseUrl = this.client.getBaseUrl();
        const loginUrl = `${hubBaseUrl}/api/calm/auth/plugin-login?port=${port}&nonce=${nonce}`;

        return new Promise((resolve) => {
            const timeout = setTimeout(() => {
                server.close();
                resolve(undefined);
            }, 120_000);

            const server = http.createServer((req, res) => {
                const reply = (status: number, title: string, text: string) => {
                    res.writeHead(status, { 'Content-Type': 'text/html' });
                    res.end(`<!DOCTYPE html><html><body><h2>${title}</h2><p>${text}</p></body></html>`);
                };
                const base = `http://localhost:${port}`;
                // Any local process or web page can send a request here, so it must not throw.
                if (!URL.canParse(req.url ?? '', base)) {
                    reply(400, 'Bad request', 'Invalid address.');
                    return;
                }
                const url = new URL(req.url ?? '', base);

                if (url.pathname === '/callback') {
                    const receivedToken = url.searchParams.get('token');
                    const receivedNonce = url.searchParams.get('nonce');
                    const error = url.searchParams.get('error');

                    if (receivedNonce !== nonce) {
                        reply(400, 'Bad request', 'Invalid state parameter.');
                        return;
                    }

                    if (error) {
                        reply(200, 'Authentication failed', 'An error occurred during authentication.');
                        clearTimeout(timeout);
                        server.close();
                        resolve(undefined);
                        return;
                    }

                    if (receivedToken) {
                        reply(200, 'Authentication successful!', 'You can close this tab and return to VS Code.');
                        clearTimeout(timeout);
                        server.close();
                        resolve(receivedToken);
                    } else {
                        reply(200, 'Authentication failed', 'No token received.');
                        clearTimeout(timeout);
                        server.close();
                        resolve(undefined);
                    }
                    return;
                }
                res.writeHead(204);
                res.end();
            });

            server.listen(port, '127.0.0.1', () => {
                vscode.env.openExternal(vscode.Uri.parse(loginUrl));
            });

            server.on('error', () => {
                clearTimeout(timeout);
                resolve(undefined);
            });

            signal.addEventListener('abort', () => {
                clearTimeout(timeout);
                server.close();
                resolve(undefined);
            });
        });
    }

    private findFreePort(): Promise<number> {
        return new Promise((resolve, reject) => {
            const server = http.createServer();
            server.listen(0, () => {
                const addr = server.address();
                const port = typeof addr === 'object' && addr ? addr.port : 0;
                server.close(() => resolve(port));
            });
            server.on('error', reject);
        });
    }
}
