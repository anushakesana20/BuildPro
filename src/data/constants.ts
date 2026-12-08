import type { HouseType } from '@/types';

export const HOUSE_TYPES: HouseType[] = [
  {
    id: 'modern-house', name: 'Modern House',
    description: 'Open kitchen–living–dining arrangement, large glazing and a flat-roof exterior.',
    image: '/images/houses/modern-house/perspective.svg',
    bedrooms: 3, floors: 1, minPlotSize: '30 × 50 ft', approxArea: '1200–1800 sq ft',
    features: ['Open-plan living', 'Large windows', 'Flat roof', 'Wide living–dining opening'],
  },
  {
    id: 'luxury-house', name: 'Luxury House',
    description: 'Largest room sizes, strict bedroom privacy and a columned entrance portico.',
    image: '/images/houses/luxury-house/perspective.svg',
    bedrooms: 4, floors: 2, minPlotSize: '40 × 60 ft', approxArea: '2500–4000 sq ft',
    features: ['Spacious rooms', 'Private bedroom wing', 'Entrance portico', 'Premium glazing'],
  },
  {
    id: 'farmhouse', name: 'Farmhouse',
    description: 'Spread-out hall-centred plan with generous windows, timber-look pillars and a sloped roof.',
    image: '/images/houses/farmhouse/perspective.svg',
    bedrooms: 3, floors: 1, minPlotSize: '40 × 60 ft', approxArea: '1500–2500 sq ft',
    features: ['Central living hall', 'Sloped roof', 'Large garden-facing windows', 'Single storey'],
  },
  {
    id: 'contemporary-house', name: 'Contemporary House',
    description: 'Flexible, connected living spaces with bedrooms opening from a central hub.',
    image: '/images/houses/contemporary-house/perspective.svg',
    bedrooms: 3, floors: 1, minPlotSize: '30 × 50 ft', approxArea: '1200–1800 sq ft',
    features: ['Connected spaces', 'Feature facade blocks', 'Wide glazing', 'Flexible layout'],
  },
  {
    id: 'kerala-house', name: 'Kerala-Style House',
    description: 'Central hall with rooms around it, pooja near the entrance, pillared front and sloped tiled roof.',
    image: '/images/houses/kerala-house/perspective.svg',
    bedrooms: 3, floors: 1, minPlotSize: '30 × 50 ft', approxArea: '1200–2000 sq ft',
    features: ['Sloped tiled roof', 'Pillared front', 'Central hall', 'Pooja near entrance'],
  },
  {
    id: 'courtyard-house', name: 'Courtyard House',
    description: 'A central open-to-sky courtyard with rooms arranged on both sides (needs a deep enough plot).',
    image: '/images/houses/courtyard-house/perspective.svg',
    bedrooms: 3, floors: 1, minPlotSize: '40 × 60 ft', approxArea: '1800–2600 sq ft',
    features: ['Central courtyard', 'Cross ventilation', 'Rooms open to the court', 'Garden feel'],
  },
  {
    id: '1bhk',
    name: '1 BHK',
    description: 'Compact single-bedroom layout ideal for small plots and starter homes.',
    image: '/images/houses/1bhk/perspective.svg',
    bedrooms: 1,
    floors: 1,
    minPlotSize: '20 × 30 ft',
    approxArea: '450–600 sq ft',
    features: ['1 Bedroom', '1 Bathroom', 'Kitchen', 'Living Room'],
  },
  {
    id: '2bhk',
    name: '2 BHK',
    description: 'Two-bedroom home suitable for small families on compact plots.',
    image: '/images/houses/2bhk/perspective.svg',
    bedrooms: 2,
    floors: 1,
    minPlotSize: '30 × 40 ft',
    approxArea: '700–1000 sq ft',
    features: ['2 Bedrooms', '2 Bathrooms', 'Kitchen', 'Living Room'],
  },
  {
    id: '3bhk',
    name: '3 BHK',
    description: 'Three-bedroom layout for medium to large families needing more space.',
    image: '/images/houses/3bhk/perspective.svg',
    bedrooms: 3,
    floors: 2,
    minPlotSize: '40 × 60 ft',
    approxArea: '1200–1800 sq ft',
    features: ['3 Bedrooms', '2–3 Bathrooms', 'Kitchen', 'Dining', 'Living Room'],
  },
  {
    id: '4bhk',
    name: '4 BHK',
    description: 'Spacious four-bedroom design for larger families and premium plots.',
    image: '/images/houses/4bhk/perspective.svg',
    bedrooms: 4,
    floors: 2,
    minPlotSize: '50 × 70 ft',
    approxArea: '2000–2800 sq ft',
    features: ['4 Bedrooms', '3+ Bathrooms', 'Kitchen', 'Dining', 'Family Room'],
  },
  {
    id: 'duplex',
    name: 'Duplex',
    description: 'Two-level residential house with separate living zones per floor.',
    image: '/images/houses/duplex/perspective.svg',
    bedrooms: 3,
    floors: 2,
    minPlotSize: '30 × 50 ft',
    approxArea: '1500–2200 sq ft',
    features: ['2 Floors', '3 Bedrooms', 'Internal Staircase', 'Balcony'],
  },
  {
    id: 'villa',
    name: 'Modern Villa',
    description: 'Larger premium residential layout with open spaces and luxury features.',
    image: '/images/houses/villa/perspective.svg',
    bedrooms: 4,
    floors: 2,
    minPlotSize: '50 × 80 ft',
    approxArea: '2500–4000 sq ft',
    features: ['4+ Bedrooms', 'Large Living', 'Garden Space', 'Premium Finishes'],
  },
  {
    id: 'traditional',
    name: 'Traditional Indian House',
    description: 'Traditional layout with pooja room, courtyard feel, and Vastu-friendly spaces.',
    image: '/images/houses/traditional/perspective.svg',
    bedrooms: 3,
    floors: 2,
    minPlotSize: '30 × 40 ft',
    approxArea: '1000–1600 sq ft',
    features: ['Pooja Room', 'Courtyard', '3 Bedrooms', 'Traditional Layout'],
  },
  {
    id: 'compact',
    name: 'Compact House',
    description: 'Space-efficient design maximizing every square foot of your plot.',
    image: '/images/houses/compact/perspective.svg',
    bedrooms: 2,
    floors: 1,
    minPlotSize: '20 × 30 ft',
    approxArea: '500–800 sq ft',
    features: ['2 Bedrooms', 'Open Kitchen', 'Compact Living', 'Efficient Layout'],
  },
  {
    id: 'rental',
    name: 'Rental / Investment House',
    description: 'Practical multi-unit layout designed for rental income generation.',
    image: '/images/houses/rental/perspective.svg',
    bedrooms: 4,
    floors: 2,
    minPlotSize: '30 × 40 ft',
    approxArea: '1400–2000 sq ft',
    features: ['Multi-Unit', 'Separate Entrances', '4 Bedrooms', 'Investment Focused'],
  },
];

export const ROOM_TYPES = [
  { type: 'living', label: 'Living Room', default: true },
  { type: 'dining', label: 'Dining Room', default: true },
  { type: 'kitchen', label: 'Kitchen', default: true },
  { type: 'utility', label: 'Utility', default: false },
  { type: 'pooja', label: 'Pooja Room', default: false },
  { type: 'study', label: 'Study Room', default: false },
  { type: 'store', label: 'Store Room', default: false },
  { type: 'balcony', label: 'Balcony', default: false },
  { type: 'parking', label: 'Parking', default: true },
  { type: 'family', label: 'Family Room', default: false },
  { type: 'guest', label: 'Guest Room', default: false },
];

export const ROAD_DIRECTIONS = ['North', 'South', 'East', 'West'];
export const FACING_DIRECTIONS = ['North', 'South', 'East', 'West', 'North-East', 'North-West', 'South-East', 'South-West'];

export const EXTERIOR_STYLES = [
  { id: 'modern', label: 'Modern', wallColor: '#e8e8e8', roofColor: '#3a3a3a' },
  { id: 'contemporary', label: 'Contemporary', wallColor: '#d4c5a9', roofColor: '#5a4a3a' },
  { id: 'traditional', label: 'Traditional', wallColor: '#c9a96e', roofColor: '#8b4513' },
  { id: 'minimalist', label: 'Minimalist', wallColor: '#f5f5f5', roofColor: '#2a2a2a' },
  { id: 'luxury', label: 'Luxury', wallColor: '#e0d0b0', roofColor: '#4a3a2a' },
];

export const WALL_FINISHES = [
  { id: 'paint', label: 'Paint' },
  { id: 'stone', label: 'Stone' },
  { id: 'brick', label: 'Brick' },
  { id: 'concrete', label: 'Concrete' },
];

export const ROOF_STYLES = [
  { id: 'flat', label: 'Flat' },
  { id: 'sloped', label: 'Sloped' },
  { id: 'modern', label: 'Modern Flat' },
];

export const WINDOW_STYLES = [
  { id: 'standard', label: 'Standard' },
  { id: 'large', label: 'Large Glass' },
  { id: 'contemporary', label: 'Contemporary' },
];

export const VASTU_GUIDELINES = [
  { aspect: 'Entrance', direction: 'North or East', note: 'Main entrance facing North or East is considered auspicious.' },
  { aspect: 'Kitchen', direction: 'South-East', note: 'Kitchen in the South-East corner (Agni corner).' },
  { aspect: 'Master Bedroom', direction: 'South-West', note: 'Master bedroom in the South-West for stability.' },
  { aspect: 'Pooja Room', direction: 'North-East', note: 'Pooja room in the North-East corner (Ishan corner).' },
  { aspect: 'Bathroom', direction: 'North-West or West', note: 'Bathrooms in the North-West or West zone.' },
  { aspect: 'Staircase', direction: 'South, West, or South-West', note: 'Staircase placed in South, West, or South-West.' },
];

/**
 * QUANTITY factors only. This file holds NO prices: every rate comes from the Materials & Rates table (materials) and the
 * Labour Rates (government reference table). `rateName` is the lookup key of the row in the `materials` table, `unit` the unit the
 * quantity is expressed in (a stored rate is used only when its unit matches).
 */
export const MATERIALS_BASE = [
  { name: 'Cement', rateName: 'Cement', unit: 'bag', ratePerSqft: 0.4 },
  { name: 'Sand', rateName: 'Sand', unit: 'cubic ft', ratePerSqft: 1.2 },
  { name: 'Bricks / Blocks', rateName: 'Bricks / Blocks', unit: 'piece', ratePerSqft: 8 },
  { name: 'Steel (TMT)', rateName: 'Steel (TMT)', unit: 'kg', ratePerSqft: 3.5 },
  { name: 'Paint', rateName: 'Paint', unit: 'litre', ratePerSqft: 0.15 },
  { name: 'Tiles / Flooring', rateName: 'Tiles / Flooring', unit: 'sq ft', ratePerSqft: 1 },
  { name: 'Aggregate', rateName: 'Aggregate', unit: 'cubic ft', ratePerSqft: 0.8 },
  { name: 'Electrical materials', rateName: 'Electrical materials', unit: 'sq ft built-up', ratePerSqft: 1 },
  { name: 'Plumbing materials', rateName: 'Plumbing materials', unit: 'sq ft built-up', ratePerSqft: 1 },
];

/**
 * Labour QUANTITY model (workers and days per floor). No wages here: the day rate is looked up from the Labour Rates
 * (A.P. Common SoR 2026-27 government reference rows, `gov_reference_rates`) by `govCode`.
 */
export const LABOUR_TYPES = [
  { name: 'Mason', category: 'Mason', workersPerFloor: 2, daysPerFloor: 30, govCode: 'LAB-00011' },
  { name: 'Helper', category: 'General Labour', workersPerFloor: 3, daysPerFloor: 30, govCode: 'LAB-00120' },
  { name: 'Electrician', category: 'Electrician', workersPerFloor: 1, daysPerFloor: 10, govCode: 'LAB-00005' },
  { name: 'Plumber', category: 'Plumber', workersPerFloor: 1, daysPerFloor: 10, govCode: 'LAB-00036' },
  { name: 'Painter', category: 'Painter', workersPerFloor: 2, daysPerFloor: 8, govCode: 'LAB-00035' },
  { name: 'Carpenter', category: 'Carpenter', workersPerFloor: 1, daysPerFloor: 12, govCode: 'LAB-00004' },
];

export const LABOUR_CATEGORIES = ['Mason', 'Carpenter', 'Electrician', 'Plumber', 'Painter', 'Tile Worker', 'Welder', 'General Construction Worker', 'Roofing Worker', 'Interior Worker', 'POP/Ceiling Worker'];

export const LABOUR_LOCATIONS = ['Guntur', 'Vijayawada', 'Amaravati', 'Tenali', 'Hyderabad', 'Visakhapatnam', 'Bengaluru', 'Chennai'];

export const DEMO_PROJECTS = [
  {
    name: 'Demo — Compact 2 BHK',
    plot_length_ft: 30,
    plot_width_ft: 40,
    floors: 1,
    house_type: '2 BHK',
    bedrooms: 2,
    bathrooms: 2,
  },
  {
    name: 'Demo — Family 3 BHK',
    plot_length_ft: 40,
    plot_width_ft: 60,
    floors: 2,
    house_type: '3 BHK',
    bedrooms: 3,
    bathrooms: 3,
  },
  {
    name: 'Demo — Premium 4 BHK Villa',
    plot_length_ft: 50,
    plot_width_ft: 80,
    floors: 2,
    house_type: 'Modern Villa',
    bedrooms: 4,
    bathrooms: 4,
  },
];
