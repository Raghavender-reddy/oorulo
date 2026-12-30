import type { SupabaseClient } from '@supabase/supabase-js';
import imageCompression from 'browser-image-compression';
import {
  NetworkError,
  UnauthorizedError,
  ValidationError,
  err,
  ok,
  type DomainError,
  type Result,
} from '@/shared/lib/result';
import type { IStorageProvider, UploadedImage } from '@/shared/ports/IStorageProvider';
import { SupabaseStorageAdapter } from '@/shared/adapters/supabase/SupabaseStorageAdapter';

const ALLOWED_IMAGE_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export class R2StorageAdapter implements IStorageProvider {
  private readonly client: SupabaseClient;
  private readonly fallback: SupabaseStorageAdapter;

  constructor(client: SupabaseClient) {
    this.client = client;
    this.fallback = new SupabaseStorageAdapter(client);
  }

  public async uploadCompressedImage(
    file: File,
    folderPrefix: string,
  ): Promise<Result<UploadedImage, DomainError>> {
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      return err(new ValidationError('Only WebP, JPEG, or PNG images are supported'));
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return err(new ValidationError('Image must be under 5 MB before compression'));
    }

    const { data: sessionData } = await this.client.auth.getSession();
    if (!sessionData.session) {
      return err(new UnauthorizedError('Sign in to upload product images'));
    }

    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 0.18,
        maxWidthOrHeight: 1080,
        useWebWorker: true,
        fileType: 'image/webp',
      });

      const contentType = compressed.type || 'image/webp';
      const { data: presignData, error: presignErr } = await this.client.functions.invoke(
        'r2-presigned-upload',
        {
          body: {
            action: 'PUT',
            contentType,
            sizeBytes: compressed.size,
            folderPrefix,
          },
        },
      );

      if (!presignErr && presignData?.uploadUrl && presignData?.publicUrl) {
        const putRes = await fetch(presignData.uploadUrl as string, {
          method: 'PUT',
          headers: {
            'Content-Type': String(presignData.requiredContentType || contentType),
          },
          body: compressed,
        });

        if (!putRes.ok) {
          return err(new NetworkError(`R2 upload failed (${putRes.status})`));
        }

        return ok({
          objectPath: String(presignData.objectKey),
          publicUrl: String(presignData.publicUrl),
          sizeBytes: compressed.size,
        });
      }

      // Only fall back to Supabase Storage when R2 is explicitly unconfigured (HTTP 503).
      // Auth/permission/validation failures must surface to the caller instead of silently downgrading.
      const errStatus = (presignErr as { context?: { status?: number } } | null)?.context?.status;
      if (errStatus === 503) {
        return this.fallback.uploadCompressedImage(file, folderPrefix);
      }
      if (errStatus === 401 || errStatus === 403) {
        return err(new UnauthorizedError('You do not have permission to upload images to this folder.'));
      }
      if (presignErr) {
        return err(new NetworkError(presignErr.message || 'Could not prepare image upload.'));
      }
      return this.fallback.uploadCompressedImage(file, folderPrefix);
    } catch (caught) {
      return err(new NetworkError('Image upload failed. Please try again.', caught));
    }
  }
}
