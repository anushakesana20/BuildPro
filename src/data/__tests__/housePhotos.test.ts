import { describe, expect, it } from 'vitest';
import { HOUSE_TYPES } from '@/data/constants';
import { HOUSE_PHOTOS } from '@/data/housePhotos.generated';
import { photoCredit, photosForHouseType } from '@/data/housePhotos';

describe('house photographs (copied verbatim from the reference project)', () => {
  it('every photo key is a real building type id', () => {
    const ids = new Set(HOUSE_TYPES.map(h => h.id));
    for (const k of Object.keys(HOUSE_PHOTOS)) expect(ids.has(k), k).toBe(true);
  });
  it('every URL is an images.pexels.com photo URL with a numeric id, no duplicates inside a type', () => {
    for (const [k, list] of Object.entries(HOUSE_PHOTOS)) {
      const seen = new Set<string>();
      for (const p of list) {
        for (const u of [p.url, p.thumbUrl]) if (u) expect(u, k).toMatch(/^https:\/\/images\.pexels\.com\/photos\/\d+\/pexels-photo-\d+\.(jpeg|png)\?/);
        expect(p.url).toContain(`/photos/${p.pexelsId}/`);
        expect(seen.has(p.pexelsId), `${k} duplicate ${p.pexelsId}`).toBe(false); seen.add(p.pexelsId);
      }
    }
  });
  it('only the first (card) photograph carries a credit; no placeholder credits; types without photos return []', () => {
    for (const list of Object.values(HOUSE_PHOTOS)) {
      list.slice(1).forEach(p => expect(p.photographer).toBeUndefined());
      for (const p of list) expect(p.photographer ?? '').not.toMatch(/^pexels user$/i);
    }
    expect(photosForHouseType('modern-house')).toEqual([]);
    expect(photoCredit({ pexelsId: '1', url: 'x' })).toMatch(/not recorded/);
    expect(photoCredit(photosForHouseType('3bhk')[0])).toBe('Photo by Curtis Adams on Pexels');
  });
  it('no photograph is shared between building types except the Villa / Luxury pair (same source entry)', () => {
    const owner = new Map<string, string>();
    for (const [k, list] of Object.entries(HOUSE_PHOTOS)) for (const p of list) {
      const o = owner.get(p.pexelsId);
      if (o && o !== k) expect([o, k].sort().join('+'), p.pexelsId).toBe('luxury-house+villa');
      owner.set(p.pexelsId, k);
    }
  });
});
