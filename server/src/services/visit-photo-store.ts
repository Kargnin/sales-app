import sharp from 'sharp';
import {
  MAX_VISIT_PHOTO_BYTES,
  MAX_VISIT_PHOTO_DIMENSION,
} from '@sales-app/shared';
import { config } from '../config.js';
import { CommandError } from '../db/errors.js';
import { s3VisitPhotos } from './s3-visit-photos.js';

export const visitPhotoStore = s3VisitPhotos(config.VISIT_S3);

function invalidPhoto(): never {
  throw new CommandError(400, 'Invalid Visit photo');
}

export async function validateVisitPhoto(bytes: Buffer) {
  if (bytes.length > MAX_VISIT_PHOTO_BYTES)
    throw new CommandError(413, 'Visit photo too large');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) invalidPhoto();

  const image = sharp(bytes, {
    limitInputPixels: MAX_VISIT_PHOTO_DIMENSION ** 2,
  });
  const { format, width, height } = await image.metadata().catch(invalidPhoto);
  if (
    format !== 'jpeg' ||
    width > MAX_VISIT_PHOTO_DIMENSION ||
    height > MAX_VISIT_PHOTO_DIMENSION
  )
    invalidPhoto();

  // Decode the pixels, apply camera rotation and discard embedded metadata
  // (including GPS) and trailing data. Never persist the submitted bytes.
  const { data: jpeg, info } = await image
    .autoOrient()
    .jpeg({ quality: 85 })
    .toBuffer({ resolveWithObject: true })
    .catch(invalidPhoto);
  if (jpeg.length > MAX_VISIT_PHOTO_BYTES)
    throw new CommandError(413, 'Visit photo too large');
  return { jpeg, width: info.width, height: info.height };
}
