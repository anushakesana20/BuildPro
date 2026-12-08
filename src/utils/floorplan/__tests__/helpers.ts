import type { PlotDetails, ProjectRequirements } from '@/types';

export const ALL_OPTIONAL = ['living', 'dining', 'kitchen', 'utility', 'pooja', 'study', 'store', 'balcony', 'parking', 'family', 'guest'];
const LABELS: Record<string, string> = {
  living: 'Living Room', dining: 'Dining Room', kitchen: 'Kitchen', utility: 'Utility', pooja: 'Pooja Room', study: 'Study Room',
  store: 'Store Room', balcony: 'Balcony', parking: 'Parking', family: 'Family Room', guest: 'Guest Room',
};

export function req(selected: string[], bedrooms: number, bathrooms: number, vastu = false): ProjectRequirements {
  return {
    bedrooms, bathrooms, vastu,
    rooms: ALL_OPTIONAL.map(t => ({ type: t, label: LABELS[t], selected: selected.includes(t) })),
  } as ProjectRequirements;
}

export function plot(length_ft: number, width_ft: number, floors = 1, road = 'South', sb = { f: 5, r: 3, l: 3, rt: 3 }): PlotDetails {
  return {
    length_ft, width_ft, floors, roadDirection: road, plotFacing: 'North', location: '',
    frontSetback: sb.f, rearSetback: sb.r, leftSetback: sb.l, rightSetback: sb.rt,
  } as unknown as PlotDetails;
}
