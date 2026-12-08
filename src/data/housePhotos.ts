import { HOUSE_PHOTOS, type HousePhoto } from './housePhotos.generated';

export type { HousePhoto };

/** Genuine Pexels photographs for a building type id (e.g. '3bhk'). Empty when the reference project had none for that type. */
export function photosForHouseType(id: string): HousePhoto[] {
  return HOUSE_PHOTOS[id] ?? [];
}

/** Credit line for a photograph, or null when no photographer is recorded (nothing is invented). */
export function photoCredit(p: HousePhoto): string {
  return p.photographer ? `Photo by ${p.photographer} on Pexels` : 'Photo from Pexels (photographer not recorded)';
}
