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

const ALLOWED_IMAGE_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const BUCKET_NAME = 'marketplace-media';

export class SupabaseStorageAdapter implements IStorageProvider {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public async uploadCompressedImage(
    file: File,
    folderPrefix: string,
  ): Promise<Result<UploadedImage, DomainError>> {
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      return err(new ValidationError('Only WebP, JPEG, or PNG images are supported'));
    }

    try {
      const { data: userData } = await this.client.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) {
        return err(new UnauthorizedError('Sign in to upload images'));
      }

      const compressed = await imageCompression(file, {
        maxSizeMB: 0.15,
        maxWidthOrHeight: 1080,
        useWebWorker: true,
        fileType: 'image/webp',
      });

      const cleanPrefix = folderPrefix.replace(/^\/+|\/+$/g, '');
      const objectPath = `${userId}/${cleanPrefix}/${crypto.randomUUID()}.webp`;

      const { error } = await this.client.storage
        .from(BUCKET_NAME)
        .upload(objectPath, compressed, {
          contentType: 'image/webp',
          cacheControl: '31536000',
          upsert: false,
        });

      if (error) {
        return err(new NetworkError(error.message || 'Image upload failed', error));
      }

      const { data: publicData } = this.client.storage
        .from(BUCKET_NAME)
        .getPublicUrl(objectPath);

      return ok({
        objectPath,
        publicUrl: publicData.publicUrl,
        sizeBytes: compressed.size,
      });
    } catch (caught) {
      return err(new NetworkError('Failed to compress and upload image', caught));
    }
  }
}
