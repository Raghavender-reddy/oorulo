import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

const ALLOWED_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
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

  const queryParams = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${params.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': expires,
    'X-Amz-SignedHeaders': 'host',
  });
  queryParams.sort();

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    params.method,
    canonicalUri,
    queryParams.toString(),
    canonicalHeaders,
    'host',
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
    const rawFolder = String(body.folderPrefix ?? 'catalog').replace(/[^a-zA-Z0-9/_-]/g, '');
    const folderPrefix = rawFolder.replace(/\.{2,}/g, '').replace(/^\/+|\/+$/g, '') || 'catalog';

    const ALLOWED_FOLDERS = new Set(['catalog', 'products', 'shops', 'banners', 'offers', 'avatars', 'support']);
    const topFolder = folderPrefix.split('/')[0] ?? '';
    if (!ALLOWED_FOLDERS.has(topFolder)) {
      return jsonResponse({ error: 'Invalid upload folder' }, 400);
    }

    const adminOnlyFolders = new Set(['catalog', 'products', 'banners', 'offers']);
    const isAdminFolder = adminOnlyFolders.has(topFolder);

    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const adminClient = supabaseServiceKey ? createClient(supabaseUrl, supabaseServiceKey) : userClient;
    const { data: callerRoles } = await adminClient
      .from('user_roles')
      .select('role_code')
      .eq('user_id', userData.user.id)
      .eq('is_active', true);
    const staffRoles = new Set([
      'SUPER_ADMIN',
      'ADMIN',
      'OPERATIONS_MANAGER',
      'CATALOG_MANAGER',
      'INVENTORY_MANAGER',
    ]);
    const isCatalogStaff =
      Array.isArray(callerRoles) && callerRoles.some((r) => staffRoles.has(String(r.role_code)));

    if (action === 'DELETE') {
      if (typeof body.objectKey !== 'string' || !body.objectKey.trim()) {
        return jsonResponse({ error: 'objectKey is required for DELETE' }, 400);
      }
      const normalizedKey = body.objectKey.replace(/^\/+/, '');
      if (normalizedKey.includes('..')) {
        return jsonResponse({ error: 'Invalid objectKey' }, 400);
      }
      const ownsObject = normalizedKey.includes(`/${userData.user.id}/`);
      if (!ownsObject && !isCatalogStaff) {
        return jsonResponse({ error: 'Forbidden: cannot delete another user or catalog object' }, 403);
      }
    } else if (action === 'PUT') {
      if (isAdminFolder && !isCatalogStaff) {
        return jsonResponse({ error: 'Forbidden: staff role required to upload to this folder' }, 403);
      }
      if (!ALLOWED_TYPES.has(contentType)) {
        return jsonResponse({ error: 'Unsupported image type' }, 400);
      }
      if (sizeBytes <= 0 || sizeBytes > MAX_SIZE_BYTES) {
        return jsonResponse({ error: 'Image exceeds 5 MB limit' }, 400);
      }
    } else {
      return jsonResponse({ error: 'Unsupported action' }, 400);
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
    const objectKey =
      action === 'DELETE' && typeof body.objectKey === 'string'
        ? body.objectKey.replace(/^\/+/, '')
        : `${folderPrefix}/${userData.user.id}/${crypto.randomUUID()}.${ext}`;

    const uploadUrl = await createR2PresignedUrl({
      method: action === 'DELETE' ? 'DELETE' : 'PUT',
      accountId,
      accessKeyId,
      secretAccessKey,
      bucket,
      objectKey,
      contentType,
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
