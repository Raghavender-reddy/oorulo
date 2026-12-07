import type { DomainError, Result } from '@/shared/lib/result';

export interface UploadedImage {
  readonly objectPath: string;
  readonly publicUrl: string;
  readonly sizeBytes: number;
}

export interface IStorageProvider {
  uploadCompressedImage(
    file: File,
    folderPrefix: string,
  ): Promise<Result<UploadedImage, DomainError>>;
}
