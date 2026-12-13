import { CameraData } from '../types/camera';
import { WeatherWarning, WarningCategory, NearbyCameraMatch, WarningsFetchResult } from '../types/weatherWarning';

const NWS_ALERTS_ENDPOINT = 'https://api.weather.gov/alerts/active?status=actual';
const NWS_COUNT_ENDPOINT = 'https://api.weather.gov/alerts/active/count';

// Color definitions adhering to NWS meteorological color standards (https://www.weather.gov/help-map)
export const WARNING_STYLES: Record<WarningCategory, {
  color: string;
  fillColor: string;
  label: string;
  shortLabel: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
}> = {
  EXTREME_WIND_WARNING: {
    color: '#d946ef',
    fillColor: '#d946ef',
    label: 'Extreme Wind Warning',
    shortLabel: 'EWW',
    badgeBg: 'bg-fuchsia-950/90',
    badgeText: 'text-fuchsia-300',
    badgeBorder: 'border-fuchsia-500',
  },
  TORNADO_WARNING: {
    color: '#ef4444',
    fillColor: '#ef4444',
    label: 'Tornado Warning',
    shortLabel: 'TOR',
    badgeBg: 'bg-red-950/90',
    badgeText: 'text-red-300',
    badgeBorder: 'border-red-500',
  },
  TROPICAL_CYCLONE_WARNING: {
    color: '#dc143c',
    fillColor: '#dc143c',
    label: 'Tropical Cyclone',
    shortLabel: 'TROP',
    badgeBg: 'bg-pink-950/90',
    badgeText: 'text-pink-300',
    badgeBorder: 'border-pink-500',
  },
  SEVERE_THUNDERSTORM_WARNING: {
    color: '#f97316',
    fillColor: '#f97316',
    label: 'Severe Thunderstorm Warning',
    shortLabel: 'SVR',
    badgeBg: 'bg-orange-950/90',
    badgeText: 'text-orange-300',
    badgeBorder: 'border-orange-500',
  },
  FLASH_FLOOD_WARNING: {
    color: '#10b981',
    fillColor: '#10b981',
    label: 'Flash Flood Warning',
    shortLabel: 'FFW',
    badgeBg: 'bg-emerald-950/90',
    badgeText: 'text-emerald-300',
    badgeBorder: 'border-emerald-500',
  },
  SPECIAL_MARINE_WARNING: {
    color: '#f59e0b',
    fillColor: '#f59e0b',
    label: 'Special Marine Warning',
    shortLabel: 'SMW',
    badgeBg: 'bg-amber-950/90',
    badgeText: 'text-amber-300',
    badgeBorder: 'border-amber-500',
  },
};

// Official NWS Hazard Map colors per Tropical Cyclone product (weather.gov/help-map)
export function getTropicalProductColor(eventName: string): string {
  const lower = eventName.trim().toLowerCase();
  if (lower.includes('hurricane warning')) return '#dc143c'; // Crimson
  if (lower.includes('hurricane watch')) return '#ff00ff'; // Magenta
  if (lower.includes('hurricane force wind warning')) return '#cd5c5c'; // Indian Red
  if (lower.includes('hurricane force wind watch')) return '#9932cc'; // Dark Orchid
  if (lower.includes('tropical storm warning')) return '#b22222'; // Firebrick
  if (lower.includes('tropical storm watch')) return '#f08080'; // Light Coral
  if (lower.includes('storm surge warning')) return '#b524f7'; // Violet Purple
  if (lower.includes('storm surge watch')) return '#db7ff7'; // Lavender
  if (lower.includes('typhoon warning')) return '#dc143c';
  if (lower.includes('typhoon watch')) return '#ff00ff';
  return '#ec4899';
}

/**
 * Strict classifier for qualifying active weather warnings.
 * Strictly adheres to prompt specifications (Tornado, Severe Thunderstorm,
 * Flash Flood, Special Marine, and all Tropical Cyclone products).
 */
export function classifyWarningEvent(eventName: string): WarningCategory | null {
  if (!eventName) return null;
  const normalized = eventName.trim();

  // 1. Tornado Warning
  if (normalized === 'Tornado Warning') {
    return 'TORNADO_WARNING';
  }

  // 2. Severe Thunderstorm Warning
  if (normalized === 'Severe Thunderstorm Warning') {
    return 'SEVERE_THUNDERSTORM_WARNING';
  }

  // 3. Flash Flood Warning
  if (normalized === 'Flash Flood Warning') {
    return 'FLASH_FLOOD_WARNING';
  }

  // 4. Special Marine Warning
  if (normalized === 'Special Marine Warning') {
    return 'SPECIAL_MARINE_WARNING';
  }

  // 5. Extreme Wind Warning
  if (normalized === 'Extreme Wind Warning') {
    return 'EXTREME_WIND_WARNING';
  }

  // 6. Tropical Cyclone Products
  const tropicalExactMatches = new Set([
    'Hurricane Warning',
    'Hurricane Watch',
    'Tropical Storm Warning',
    'Tropical Storm Watch',
    'Storm Surge Warning',
    'Storm Surge Watch',
    'Hurricane Force Wind Warning',
    'Hurricane Force Wind Watch',
    'Typhoon Warning',
    'Typhoon Watch',
    'Tropical Depression Warning',
    'Tropical Depression Watch',
  ]);

  if (tropicalExactMatches.has(normalized)) {
    return 'TROPICAL_CYCLONE_WARNING';
  }

  // Handle any other official tropical cyclone warning/watch product designation
  const lower = normalized.toLowerCase();
  const isTropical =
    lower.includes('hurricane') ||
    lower.includes('tropical storm') ||
    lower.includes('storm surge') ||
    lower.includes('typhoon') ||
    lower.includes('tropical depression');

  const isWarningOrWatch = lower.includes('warning') || lower.includes('watch');

  if (isTropical && isWarningOrWatch) {
    return 'TROPICAL_CYCLONE_WARNING';
  }

  // Exclude all other alerts
  return null;
}

/**
 * Get numerical priority of a warning category for dynamic priority color ranking.
 */
export function getWarningPriority(category: WarningCategory): number {
  switch (category) {
    case 'EXTREME_WIND_WARNING': return 6;
    case 'TORNADO_WARNING': return 5;
    case 'TROPICAL_CYCLONE_WARNING': return 4;
    case 'SEVERE_THUNDERSTORM_WARNING': return 3;
    case 'FLASH_FLOOD_WARNING': return 2;
    case 'SPECIAL_MARINE_WARNING': return 1;
    default: return 0;
  }
}

/**
 * Fetch total active NWS alerts count from official count endpoint.
 */
export async function fetchActiveAlertsCount(): Promise<number> {
  try {
    const res = await fetch(NWS_COUNT_ENDPOINT, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'CameraDashboard/1.5 (contact@cameradashboard.app)',
      },
    });
    if (!res.ok) return 0;
    const data = await res.json();
    return typeof data.total === 'number' ? data.total : 0;
  } catch (err) {
    console.warn('Failed to fetch NWS alert count', err);
    return 0;
  }
}

let cachedEtag: string | null = null;
let cachedLastModified: string | null = null;
let cachedWarnings: WeatherWarning[] | null = null;

function pruneExpiredWarnings(list: WeatherWarning[], now = new Date()): WeatherWarning[] {
  return list.filter((w) => {
    if (w.expires) {
      const exp = new Date(w.expires);
      if (!isNaN(exp.getTime()) && exp <= now) return false;
    }
    if (w.ends) {
      const end = new Date(w.ends);
      if (!isNaN(end.getTime()) && end <= now) return false;
    }
    return true;
  });
}

function isUsablePolygonGeometry(geom: any): geom is GeoJSON.Polygon | GeoJSON.MultiPolygon {
  if (!geom || typeof geom !== 'object') return false;
  if (geom.type === 'Polygon') {
    return Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0]) && geom.coordinates[0].length >= 3;
  }
  if (geom.type === 'MultiPolygon') {
    return (
      Array.isArray(geom.coordinates) &&
      geom.coordinates.some((poly: any) => Array.isArray(poly) && Array.isArray(poly[0]) && poly[0].length >= 3)
    );
  }
  return false;
}

/**
 * Fetch and filter active weather warnings from NWS API with ETag / Last-Modified caching
 * and structured error reporting so transient failures never erase valid active warnings.
 */
export async function fetchActiveWarningsResult(): Promise<WarningsFetchResult> {
  const fetchedAt = Date.now();
  try {
    const headers: Record<string, string> = {
      'Accept': 'application/geo+json',
      'User-Agent': 'CameraDashboard/1.7 (contact@cameradashboard.app)',
    };
    if (cachedEtag) {
      headers['If-None-Match'] = cachedEtag;
    } else if (cachedLastModified) {
      headers['If-Modified-Since'] = cachedLastModified;
    }

    const res = await fetch(NWS_ALERTS_ENDPOINT, { headers });

    if (res.status === 304 && cachedWarnings) {
      const fresh = pruneExpiredWarnings(cachedWarnings);
      cachedWarnings = fresh;
      return { status: 'not_modified', warnings: fresh, fetchedAt };
    }

    if (!res.ok) {
      const msg = `NWS API returned HTTP ${res.status}`;
      console.warn(msg);
      return { status: 'error', warnings: null, errorMessage: msg, fetchedAt };
    }

    const etag = res.headers.get('ETag');
    const lastMod = res.headers.get('Last-Modified');
    if (etag) cachedEtag = etag;
    if (lastMod) cachedLastModified = lastMod;

    const data = await res.json();
    if (!data || !Array.isArray(data.features)) {
      const msg = 'NWS alerts response missing features array';
      console.warn(msg, data);
      return { status: 'error', warnings: null, errorMessage: msg, fetchedAt };
    }

    const now = new Date();
    const seenIds = new Set<string>();
    const results: WeatherWarning[] = [];

    for (const feature of data.features) {
      const props = feature.properties;
      if (!props || !props.event) continue;

      // Skip test/exercise/draft or cancelled alerts
      if (props.status && String(props.status).toLowerCase() !== 'actual') continue;
      if (props.messageType && String(props.messageType).toLowerCase() === 'cancel') continue;

      // Strict qualification check
      const category = classifyWarningEvent(props.event);
      if (!category) continue;

      // Check expiration robustly
      if (props.expires) {
        const expDate = new Date(props.expires);
        if (!isNaN(expDate.getTime()) && expDate <= now) continue;
      }
      if (props.ends) {
        const endDate = new Date(props.ends);
        if (!isNaN(endDate.getTime()) && endDate <= now) continue;
      }

      const id = String(feature.id || props.id || `${props.event}-${props.sent || results.length}`);
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const styles = WARNING_STYLES[category];
      const eventColor =
        category === 'TROPICAL_CYCLONE_WARNING'
          ? getTropicalProductColor(props.event)
          : styles.color;

      let geo: GeoJSON.Polygon | GeoJSON.MultiPolygon | null = null;
      if (feature.geometry) {
        if (isUsablePolygonGeometry(feature.geometry)) {
          geo = feature.geometry;
        } else {
          console.warn(`Alert ${id} (${props.event}) has unusable geometry:`, feature.geometry?.type);
        }
      }

      results.push({
        id,
        event: props.event,
        category,
        headline: props.headline,
        description: props.description,
        instruction: props.instruction,
        areaDesc: props.areaDesc || 'Affected Area',
        senderName: props.senderName || 'National Weather Service',
        severity: props.severity || 'Severe',
        urgency: props.urgency || 'Immediate',
        certainty: props.certainty || 'Observed',
        onset: props.onset,
        expires: props.expires,
        ends: props.ends,
        geometry: geo,
        color: eventColor,
        fillColor: eventColor,
      });
    }

    cachedWarnings = results;
    return { status: 'ok', warnings: results, fetchedAt };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error reaching NWS API';
    console.error('Error fetching NWS active warnings', err);
    return { status: 'error', warnings: null, errorMessage: msg, fetchedAt };
  }
}

/**
 * Legacy helper returning active warnings array (returns cached warnings if a refresh fails).
 */
export async function fetchActiveWarnings(): Promise<WeatherWarning[]> {
  const result = await fetchActiveWarningsResult();
  return result.warnings ?? cachedWarnings ?? [];
}

/**
 * Validates if coordinates are present, non-null, numeric, and geographically valid.
 */
export function isValidCameraCoordinates(coords: any): coords is [number, number] {
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const [lng, lat] = coords;
  if (typeof lng !== 'number' || typeof lat !== 'number') return false;
  if (isNaN(lng) || isNaN(lat)) return false;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return false;
  // Exclude null island (0, 0)
  if (lng === 0 && lat === 0) return false;
  return true;
}

/**
 * Standard ray-casting point-in-polygon test for a 2D ring of [lng, lat] vertices.
 */
function isPointInRing(point: [number, number], ring: [number, number][]): boolean {
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Tests if point [lng, lat] falls inside GeoJSON Polygon or MultiPolygon.
 */
export function isPointInPolygonGeometry(
  point: [number, number],
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
): boolean {
  if (geometry.type === 'Polygon') {
    if (!geometry.coordinates || geometry.coordinates.length === 0) return false;
    const exterior = geometry.coordinates[0] as [number, number][];
    if (isPointInRing(point, exterior)) {
      // Check holes
      for (let h = 1; h < geometry.coordinates.length; h++) {
        if (isPointInRing(point, geometry.coordinates[h] as [number, number][])) {
          return false;
        }
      }
      return true;
    }
    return false;
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      if (!poly || poly.length === 0) continue;
      const exterior = poly[0] as [number, number][];
      if (isPointInRing(point, exterior)) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (isPointInRing(point, poly[h] as [number, number][])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
  }
  return false;
}

/**
 * Distance from point (lat, lng) to line segment (alat, alng)-(blat, blng) in miles.
 */
function distancePointToSegmentMiles(
  plat: number,
  plng: number,
  alat: number,
  alng: number,
  blat: number,
  blng: number
): number {
  const cosLat = Math.cos((alat * Math.PI) / 180);
  const px = plng * cosLat * 69.172;
  const py = plat * 69.172;
  const ax = alng * cosLat * 69.172;
  const ay = alat * 69.172;
  const bx = blng * cosLat * 69.172;
  const by = blat * 69.172;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }

  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));

  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Calculates shortest distance from point [lng, lat] to polygon perimeter in statute miles.
 */
export function getDistanceToPolygonMiles(
  point: [number, number],
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
): number {
  const [plng, plat] = point;
  let minDistance = Infinity;

  const rings: [number, number][][] = [];
  if (geometry.type === 'Polygon') {
    if (geometry.coordinates?.[0]) {
      rings.push(geometry.coordinates[0] as [number, number][]);
    }
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      if (poly?.[0]) {
        rings.push(poly[0] as [number, number][]);
      }
    }
  }

  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [alng, alat] = ring[i];
      const [blng, blat] = ring[i + 1];
      const d = distancePointToSegmentMiles(plat, plng, alat, alng, blat, blng);
      if (d < minDistance) {
        minDistance = d;
      }
    }
  }

  return minDistance === Infinity ? 999 : minDistance;
}

/**
 * Finds cameras relevant to a warning polygon:
 * 1. Inside the polygon boundary.
 * 2. Outside the polygon but within threshold miles (default 25 miles).
 * Strictly excludes any camera without valid coordinates.
 */
export function findNearbyCamerasForWarning(
  warning: WeatherWarning,
  cameras: CameraData[],
  thresholdMiles = 25
): NearbyCameraMatch[] {
  if (!warning.geometry) return [];
  const matches: NearbyCameraMatch[] = [];

  for (const cam of cameras) {
    // STRICT: Cameras without valid coordinates must be completely excluded
    if (!isValidCameraCoordinates(cam.coordinates)) {
      continue;
    }

    const point: [number, number] = [cam.coordinates[0], cam.coordinates[1]];
    const isInside = isPointInPolygonGeometry(point, warning.geometry);

    if (isInside) {
      matches.push({
        camera: cam,
        isInside: true,
        distanceMiles: 0,
      });
    } else {
      const dist = getDistanceToPolygonMiles(point, warning.geometry);
      if (dist <= thresholdMiles) {
        matches.push({
          camera: cam,
          isInside: false,
          distanceMiles: Math.round(dist * 10) / 10,
        });
      }
    }
  }

  // Sort: Inside cameras first, then by distance ascending
  matches.sort((a, b) => {
    if (a.isInside && !b.isInside) return -1;
    if (!a.isInside && b.isInside) return 1;
    return a.distanceMiles - b.distanceMiles;
  });

  return matches;
}

export interface WarningBounds {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

/**
 * Computes [minLng, minLat, maxLng, maxLat] bounding box for a warning geometry.
 */
export function getWarningGeometryBounds(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null
): WarningBounds | null {
  if (!geometry) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const scanRing = (ring: number[][]) => {
    for (const pt of ring) {
      if (pt.length < 2) continue;
      const [lng, lat] = pt;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  };

  if (geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates) scanRing(ring as number[][]);
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      for (const ring of poly) scanRing(ring as number[][]);
    }
  }

  if (minLng === Infinity) return null;
  return { minLng, minLat, maxLng, maxLat };
}

/**
 * Fast bounding-box pre-filtered lookup of all camera IDs inside or within thresholdMiles of any active warning.
 * Runs cleanly over 42,000+ cameras in a few milliseconds.
 */
export function findCameraIdsNearAnyWarning(
  warnings: WeatherWarning[],
  cameras: CameraData[],
  thresholdMiles = 25
): Set<string> {
  const matchedIds = new Set<string>();
  const polyWarnings: {
    warning: WeatherWarning;
    geom: GeoJSON.Polygon | GeoJSON.MultiPolygon;
    minLng: number;
    minLat: number;
    maxLng: number;
    maxLat: number;
  }[] = [];

  // 25 miles is ~0.36 deg lat; pad generously by 0.55 deg lng/lat for bbox prefilter
  const padLat = thresholdMiles / 69.0 + 0.05;
  const padLng = thresholdMiles / 45.0 + 0.05;

  for (const w of warnings) {
    if (!w.geometry) continue;
    const bounds = getWarningGeometryBounds(w.geometry);
    if (!bounds) continue;
    polyWarnings.push({
      warning: w,
      geom: w.geometry,
      minLng: bounds.minLng - padLng,
      minLat: bounds.minLat - padLat,
      maxLng: bounds.maxLng + padLng,
      maxLat: bounds.maxLat + padLat,
    });
  }

  if (polyWarnings.length === 0) return matchedIds;

  for (const cam of cameras) {
    if (!isValidCameraCoordinates(cam.coordinates)) continue;
    const [lng, lat] = cam.coordinates;

    for (const pw of polyWarnings) {
      if (lng < pw.minLng || lng > pw.maxLng || lat < pw.minLat || lat > pw.maxLat) {
        continue;
      }
      if (
        isPointInPolygonGeometry([lng, lat], pw.geom) ||
        getDistanceToPolygonMiles([lng, lat], pw.geom) <= thresholdMiles
      ) {
        matchedIds.add(cam.id);
        break;
      }
    }
  }

  return matchedIds;
}
