export type LatLon = { lat: number; lon: number };

export type GeoPoint = LatLon & { time: Date };

export type Track = {
  riderId: string;
  riderName: string;
  points: GeoPoint[];
};

export type SignType = 'city' | 'departement' | 'region' | 'country';

export type Sign = {
  id: string;
  lat: number;
  lon: number;
  type: SignType;
  name?: string;
  source: 'osm' | 'manual';
};

export type Place = { name: string; lat: number; lon: number };

export type Crossing = {
  riderId: string;
  signId: string;
  time: Date;
  distance: number; // meters, min distance to sign
  heading: number;  // degrees, rider bearing at closest approach
  at: LatLon;       // closest point on the rider's path
};

export type SignResultStatus = 'decided' | 'photo-finish' | 'no-contest';

export type SignResult = {
  sign: Sign;
  crossings: Crossing[]; // sorted ascending by time
  status: SignResultStatus;
  winnerId: string | null;
  resolvedManually: boolean;
  points: number; // points awarded to the winner (0 until a winner exists)
  lowConfidence: boolean; // town centre undetermined → entry assumed, flag for review
  crossed: boolean; // a rider physically passed this sign (any direction); among no-contest signs, distinguishes "passed only while leaving" from "never passed"
};

export type ScoreRow = {
  riderId: string;
  riderName: string;
  totalPoints: number;
};

export type ScoringOptions = {
  photoFinishMs: number;
  pointsByType: Record<SignType, number>;
};

export type BBox = { south: number; west: number; north: number; east: number };

export const DEFAULT_RADIUS_M = 30;

export const DEFAULT_SCORING: ScoringOptions = {
  photoFinishMs: 1000,
  pointsByType: { city: 1, departement: 3, region: 5, country: 10 },
};
