import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

const ALLOWED_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const ALLOWED_FOLDERS = new Set(['catalog', 'home', 'banners']);
const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const encoded = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest('SHA-256', encoded);
  return toHex(hash);
}

async function hmacSha256(key: Uint8Array | string, data: string): Promise<ArrayBuffer> {
  const rawKey = typeof key === 'string' ? new TextEncoder().encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(data));
}

async function createR2PresignedUrl(params: {
  method: 'PUT' | 'DELETE';
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  objectKey: string;
  contentType?: string;
  contentLength?: number;
  expiresIn?: number;
}): Promise<string> {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const host = `${params.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${params.bucket}/${params.objectKey}`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const expires = String(params.expiresIn ?? 300);

  const signPut = params.method === 'PUT' && params.contentType && params.contentLength;
  const signedHeaders = signPut ? 'content-length;content-type;host' : 'host';
  const queryParams = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${params.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': expires,
    'X-Amz-SignedHeaders': signedHeaders,
  });
  queryParams.sort();

  const canonicalHeaders = signPut
    ? `content-length:${params.contentLength}\ncontent-type:${params.contentType}\nhost:${host}\n`
    : `host:${host}\n`;
  const canonicalRequest = [
    params.method,
    canonicalUri,
    queryParams.toString(),
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(new Uint8Array(kDate), region);
  const kService = await hmacSha256(new Uint8Array(kRegion), service);
  const kSigning = await hmacSha256(new Uint8Array(kService), 'aws4_request');
  const signature = toHex(await hmacSha256(new Uint8Array(kSigning), stringToSign));

  return `https://${host}${canonicalUri}?${queryParams.toString()}&X-Amz-Signature=${signature}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResponse({ error: 'Invalid or expired session' }, 401);
    }

    const body = await req.json();
    const action = body.action ?? 'PUT';
    const contentType = String(body.contentType ?? 'image/webp');
    const sizeBytes = Number(body.sizeBytes ?? 0);
    const folderPrefix = String(body.folderPrefix ?? 'catalog');
    if (!ALLOWED_FOLDERS.has(folderPrefix)) {
      return jsonResponse({ error: 'Upload folder is not allowed' }, 400);
    }
    if (action !== 'PUT' && action !== 'DELETE') {
      return jsonResponse({ error: 'Unknown action' }, 400);
    }

    // Only catalogue staff may upload or delete shop images.
    const { data: canManage, error: roleErr } = await userClient.rpc('can_manage_catalog');
    if (roleErr || canManage !== true) {
      return jsonResponse({ error: 'You do not have permission to upload images' }, 403);
    }

    if (action === 'PUT') {
      if (!ALLOWED_TYPES.has(contentType)) {
        return jsonResponse({ error: 'Unsupported image type' }, 400);
      }
      if (sizeBytes <= 0 || sizeBytes > MAX_SIZE_BYTES) {
        return jsonResponse({ error: 'Image exceeds 5 MB limit' }, 400);
      }
    }

    const accountId = Deno.env.get('R2_ACCOUNT_ID');
    const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID');
    const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY');
    const bucket = Deno.env.get('R2_BUCKET_NAME') ?? 'oorulo-media';
    const publicBaseUrl = (Deno.env.get('R2_PUBLIC_BASE_URL') ?? '').replace(/\/+$/, '');

    if (!accountId || !accessKeyId || !secretAccessKey || !publicBaseUrl) {
      return jsonResponse({ error: 'Cloudflare R2 secrets are not configured on server' }, 503);
    }

    const ext = contentType === 'image/png' ? 'png' : contentType === 'image/jpeg' ? 'jpg' : 'webp';
    let objectKey = `${folderPrefix}/${userData.user.id}/${crypto.randomUUID()}.${ext}`;
    if (action === 'DELETE') {
      // A user may only delete files they uploaded themselves, inside the allowed folders.
      const requested = typeof body.objectKey === 'string' ? body.objectKey.replace(/^\/+/, '') : '';
      const own = new RegExp(`^(catalog|home|banners)/${userData.user.id}/[0-9a-f-]{36}\\.(webp|jpg|png)$`);
      if (!own.test(requested)) {
        return jsonResponse({ error: 'You can only delete your own uploads' }, 403);
      }
      objectKey = requested;
    }

    const uploadUrl = await createR2PresignedUrl({
      method: action === 'DELETE' ? 'DELETE' : 'PUT',
      accountId,
      accessKeyId,
      secretAccessKey,
      bucket,
      objectKey,
      contentType,
      contentLength: action === 'PUT' ? sizeBytes : undefined,
    });

    return jsonResponse({
      uploadUrl,
      objectKey,
      publicUrl: `${publicBaseUrl}/${objectKey}`,
      expiresInSeconds: 300,
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'R2 presign failed' }, 500);
  }
});
