import {
  createCloudflareEvidenceStore,
  createD1Adapter,
  type D1DatabaseLike,
  type R2BucketLike,
} from '../../src/server/dbAdapter.ts';
import { handleApiRequest } from '../../src/server/webApi.ts';

interface CloudflareEnv {
  DB?: D1DatabaseLike;
  EVIDENCE_BUCKET?: R2BucketLike;
  ADMIN_PASSCODE?: string;
  SESSION_SECRET?: string;
  FIREBASE_PROJECT_ID?: string;
}

interface PagesFunctionContext {
  request: Request;
  env: CloudflareEnv;
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  if (!context.env.DB) {
    return new Response(
      JSON.stringify({
        error:
          'Binding database Cloudflare D1 ("DB") belum dikonfigurasi pada Cloudflare Pages -> Settings -> Bindings.',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }

  const db = createD1Adapter(context.env.DB);
  const evidence = createCloudflareEvidenceStore(db, context.env.EVIDENCE_BUCKET);

  return handleApiRequest(context.request, {
    db,
    evidence,
    adminPasscode: context.env.ADMIN_PASSCODE,
    sessionSecret: context.env.SESSION_SECRET,
    firebaseProjectId: context.env.FIREBASE_PROJECT_ID,
  });
}
