import {
  createCloudflareEvidenceStore,
  createD1Adapter,
  type D1DatabaseLike,
  type R2BucketLike,
} from './server/dbAdapter.ts';
import { handleApiRequest } from './server/webApi.ts';

interface AssetsBindingLike {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv {
  DB?: D1DatabaseLike;
  EVIDENCE_BUCKET?: R2BucketLike;
  ASSETS?: AssetsBindingLike;
  ADMIN_PASSCODE?: string;
  SESSION_SECRET?: string;
  FIREBASE_PROJECT_ID?: string;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (!env.DB) {
        return new Response(
          JSON.stringify({
            error:
              'Binding database Cloudflare D1 ("DB") belum dikonfigurasi pada Settings -> Bindings.',
          }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          },
        );
      }

      const db = createD1Adapter(env.DB);
      const evidence = createCloudflareEvidenceStore(db, env.EVIDENCE_BUCKET);

      return handleApiRequest(request, {
        db,
        evidence,
        adminPasscode: env.ADMIN_PASSCODE,
        sessionSecret: env.SESSION_SECRET,
        firebaseProjectId: env.FIREBASE_PROJECT_ID,
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
