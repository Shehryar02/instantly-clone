// Used only for a network-isolated build verification, never for runtime deployment.
import { allowBuildLoopbackIPC } from './env-setup.js';
import { fileURLToPath } from 'node:url';
allowBuildLoopbackIPC();
process.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES = fileURLToPath(new URL('./font-mocks.cjs', import.meta.url));
process.env.NODE_ENV = 'production';
process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.NEXT_PUBLIC_APP_URL = 'https://example.test';
process.env.WORKER_MODE = 'standalone';
process.env.WORKER_STATE_DIR = '';
process.env.TRUST_PROXY_HEADERS = '0';
for (const name of ['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_OAUTH_CLIENT_SECRET_FILE','UNSUBSCRIBE_PREVIOUS_SECRET']) process.env[name] = '';
