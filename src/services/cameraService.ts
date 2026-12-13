import {
  CameraData,
  CameraFeature,
  getCameraRole,
  getSourceDisplayName,
  inferTrafficAgencyKey,
  normalizeSourceKey,
} from '../types/camera';
import { HAZCAMS_TOWER_CAMERAS } from './hazcamsData';

const API_ENDPOINT = 'https://scriptkitty.cafe/relay/atmosx/cameras';
const FL511_ARCGIS_QUERY_URL =
  'https://services.arcgis.com/3wFbqsFPLeKqOlIK/arcgis/rest/services/FL511_Traffic_Cameras/FeatureServer/0/query';

const STORAGE_KEY_FAVORITES = 'camera_dashboard_favorites_v1';
const LEGACY_STORAGE_KEY_FAVORITES = 'atmosx_favorite_cameras_v1';
const STORAGE_KEY_INACCESSIBLE = 'camera_dashboard_inaccessible_v1';

export const CENTRAL_FL_COUNTIES = new Set([
  'ORANGE',
  'SEMINOLE',
  'OSCEOLA',
  'BREVARD',
  'VOLUSIA',
  'LAKE',
  'POLK',
  'MARION',
  'SUMTER',
  'HILLSBOROUGH',
  'PINELLAS',
  'FLAGLER',
  'PASCO',
  'HERNANDO',
  'CITRUS',
  'INDIAN RIVER',
]);

export const US_STATES: Record<string, string> = {
  AL: 'Alabama',
  AK: 'Alaska',
  AZ: 'Arizona',
  AR: 'Arkansas',
  CA: 'California',
  CO: 'Colorado',
  CT: 'Connecticut',
  DE: 'Delaware',
  FL: 'Florida',
  GA: 'Georgia',
  HI: 'Hawaii',
  ID: 'Idaho',
  IL: 'Illinois',
  IN: 'Indiana',
  IA: 'Iowa',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  ME: 'Maine',
  MD: 'Maryland',
  MA: 'Massachusetts',
  MI: 'Michigan',
  MN: 'Minnesota',
  MS: 'Mississippi',
  MO: 'Missouri',
  MT: 'Montana',
  NE: 'Nebraska',
  NV: 'Nevada',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NY: 'New York',
  NC: 'North Carolina',
  ND: 'North Dakota',
  OH: 'Ohio',
  OK: 'Oklahoma',
  OR: 'Oregon',
  PA: 'Pennsylvania',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  TX: 'Texas',
  UT: 'Utah',
  VT: 'Vermont',
  VA: 'Virginia',
  WA: 'Washington',
  WV: 'West Virginia',
  WI: 'Wisconsin',
  WY: 'Wyoming',
};

function hashStreamKey(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function buildCameraSearchText(cam: CameraData): string {
  const role = cam.role || getCameraRole(cam);
  const roleLabel =
    role === 'CHASER' ? 'storm chaser' : role === 'TOWER' ? 'tower camera' : 'traffic camera dot';
  return [
    cam.name,
    cam.cleanName,
    cam.location,
    cam.stateCode,
    cam.source,
    getSourceDisplayName(cam),
    cam.county || '',
    cam.highway || '',
    roleLabel,
  ]
    .join(' ')
    .toLowerCase();
}

export function finalizeCamera(cam: CameraData, favorites?: Set<string>): CameraData {
  const role = getCameraRole(cam);
  const finalized: CameraData = {
    ...cam,
    role,
    isFavorite: favorites ? favorites.has(cam.id) : cam.isFavorite,
  };
  finalized.searchText = buildCameraSearchText(finalized);
  return finalized;
}

export function isCentralFloridaCamera(cam: CameraData): boolean {
  if (cam.stateCode?.toUpperCase() !== 'FL') return false;
  if (cam.county && CENTRAL_FL_COUNTIES.has(cam.county.trim().toUpperCase())) {
    return true;
  }
  const [lng, lat] = cam.coordinates || [0, 0];
  return lat >= 27.45 && lat <= 29.55 && lng >= -82.95 && lng <= -80.15;
}

/**
 * Curated fixed infrastructure fallback cameras ONLY (Coastal, Tower, and verified Central FL DOT).
 * Mobile storm chasers are intentionally excluded here so offline chasers never get stuck on stale coordinates.
 */
const RAW_CURATED_FEATURED_CAMERAS: CameraData[] = [
  {
    id: 'fl511-1971',
    name: 'I-4 @ MM 84.1-SECURITY EB (Orange County, FL)',
    cleanName: 'I-4 @ MM 84.1 Orlando EB',
    location: 'Orange County, FL',
    stateCode: 'FL',
    county: 'Orange',
    highway: 'I-4',
    direction: 'E',
    coordinates: [-81.375753, 28.553992],
    streamUrl: 'https://images-dis.divas.cloud/DGI/chan-9373_h.jpg',
    model: 'DEVICE',
    source: 'FL511',
    role: 'TRAFFIC',
  },
  {
    id: 'fl511-1978',
    name: 'I-4 @ MM 87.7-Lee EB (Orange County, FL)',
    cleanName: 'I-4 @ Lee Rd Orlando EB',
    location: 'Orange County, FL',
    stateCode: 'FL',
    county: 'Orange',
    highway: 'I-4',
    direction: 'E',
    coordinates: [-81.384572, 28.607619],
    streamUrl: 'https://images-dis.divas.cloud/DGI/chan-9347_h.jpg',
    model: 'DEVICE',
    source: 'FL511',
    role: 'TRAFFIC',
  },
  {
    id: 'fl511-1418',
    name: 'I-4 @ MM 96.3-TPAS EB (Seminole County, FL)',
    cleanName: 'I-4 @ MM 96.3 Seminole EB',
    location: 'Seminole County, FL',
    stateCode: 'FL',
    county: 'Seminole',
    highway: 'I-4',
    direction: 'E',
    coordinates: [-81.36217, 28.724915],
    streamUrl: 'https://images-dis.divas.cloud/DGI/chan-6307_h.jpg',
    model: 'DEVICE',
    source: 'FL511',
    role: 'TRAFFIC',
  },
  {
    id: 'fl511-2263',
    name: 'I-4 @ MM 73.7 EB Sand Lake Rd (Orange County, FL)',
    cleanName: 'I-4 @ Sand Lake Rd EB',
    location: 'Orange County, FL',
    stateCode: 'FL',
    county: 'Orange',
    highway: 'I-4',
    direction: 'E',
    coordinates: [-81.47197, 28.450034],
    streamUrl: 'https://images-dis.divas.cloud/DGI/chan-7384_h.jpg',
    model: 'DEVICE',
    source: 'FL511',
    role: 'TRAFFIC',
  },
  {
    id: 'fl511-1243',
    name: 'I-95 @ MM 205.7 NB (Brevard County, FL)',
    cleanName: 'I-95 @ MM 205.7 Brevard NB',
    location: 'Brevard County, FL',
    stateCode: 'FL',
    county: 'Brevard',
    highway: 'I-95',
    direction: 'N',
    coordinates: [-80.817232, 28.419579],
    streamUrl: 'https://images-dis.divas.cloud/DGI/chan-476_h.jpg',
    model: 'DEVICE',
    source: 'FL511',
    role: 'TRAFFIC',
  },
  {
    id: 'fl511-1260',
    name: 'I-4 @ MM 118.5 EB (Volusia County, FL)',
    cleanName: 'I-4 @ MM 118.5 Volusia EB',
    location: 'Volusia County, FL',
    stateCode: 'FL',
    county: 'Volusia',
    highway: 'I-4',
    direction: 'E',
    coordinates: [-81.228768, 29.016472],
    streamUrl: 'https://images-dis.divas.cloud/DGI/chan-9682_h.jpg',
    model: 'DEVICE',
    source: 'FL511',
    role: 'TRAFFIC',
  },
  {
    id: 'cam-ro-fl-2',
    name: 'Lous Blues Bar and Grill (Melbourne Beach, Florida)',
    cleanName: 'Melbourne Beach Coast Cam',
    location: 'Melbourne Beach, FL',
    stateCode: 'FL',
    county: 'Brevard',
    coordinates: [-80.574, 28.11583],
    streamUrl: 'https://video1.cdn.radaromega.com/live/0198e19058c4/stream.m3u8',
    model: 'DEVICE',
    source: 'RADAR_OMEGA',
    role: 'TOWER',
  },
  {
    id: 'cam-ro-fl-1',
    name: 'Ocean Grill - Vero Beach (Florida)',
    cleanName: 'Ocean Grill Coastal Cam',
    location: 'Vero Beach, FL',
    stateCode: 'FL',
    county: 'Indian River',
    coordinates: [-80.355364, 27.653072],
    streamUrl: 'https://video1.cdn.radaromega.com/live/8867d90c4528/stream.m3u8',
    model: 'DEVICE',
    source: 'RADAR_OMEGA',
    role: 'TOWER',
  },
  {
    id: 'cam-fl-axds-1',
    name: 'Jupiter Inlet (Jupiter Inlet, FL)',
    cleanName: 'Jupiter Inlet Coastal Cam',
    location: 'Jupiter Inlet, FL',
    stateCode: 'FL',
    coordinates: [-80.078, 26.948],
    streamUrl: 'https://stage-ams.srv.axds.co/stream/adaptive/noaa/jupiterinlet/hls.m3u8',
    model: 'DEVICE',
    source: 'DATABASE',
    role: 'TRAFFIC',
  },
  {
    id: 'cam-fl-axds-2',
    name: 'Panama City Beach East Cam (Panama City Beach, FL)',
    cleanName: 'Panama City Beach Ocean Cam',
    location: 'Panama City Beach, FL',
    stateCode: 'FL',
    coordinates: [-85.886, 30.22],
    streamUrl: 'https://stage-ams.srv.axds.co/stream/adaptive/gcoos/tidewaterpcb_east/hls.m3u8',
    model: 'DEVICE',
    source: 'DATABASE',
    role: 'TRAFFIC',
  },
  {
    id: 'cam-fl-axds-3',
    name: 'Panama City Beach West Cam (Panama City Beach, FL)',
    cleanName: 'Panama City Beach West Cam',
    location: 'Panama City Beach, FL',
    stateCode: 'FL',
    coordinates: [-85.886, 30.22],
    streamUrl: 'https://stage-ams.srv.axds.co/stream/adaptive/gcoos/tidewaterpcb_west/hls.m3u8',
    model: 'DEVICE',
    source: 'DATABASE',
    role: 'TRAFFIC',
  },
  {
    id: 'cam-fl-dot-1',
    name: '0517N_75_Alligator_Alley_M052 (FL)',
    cleanName: 'Alligator Alley I-75 MM 52 Traffic Cam',
    location: 'Alligator Alley, FL',
    stateCode: 'FL',
    coordinates: [-80.892882, 26.17325],
    streamUrl: 'https://images-dis.divas.cloud/DGI/chan-1_h.jpg',
    model: 'DEVICE',
    source: 'FL511',
    role: 'TRAFFIC',
  },
  {
    id: 'cam-ro-2',
    name: 'Stoddard Co EMA - Essex, MO (Essex, Missouri)',
    cleanName: 'Stoddard Co Emergency Doppler',
    location: 'Essex, MO',
    stateCode: 'MO',
    coordinates: [-89.855, 36.812],
    streamUrl: 'https://video4.cdn.radaromega.com/live/9b8854ebcb7b/stream.m3u8',
    model: 'DEVICE',
    source: 'RADAR_OMEGA',
    role: 'TOWER',
  },
  {
    id: 'cam-db-1',
    name: '085S19850CAM1SWC at W Highlands Ranch Pkwy (CO)',
    cleanName: 'Highlands Ranch Pkwy Traffic',
    location: 'Highlands Ranch, CO',
    stateCode: 'CO',
    coordinates: [-105.03658, 39.53809],
    streamUrl: 'https://publicstreamer3.cotrip.org:443/rtplive/085S19850CAM1SWC/playlist.m3u8',
    model: 'DEVICE',
    source: 'DATABASE',
    role: 'TRAFFIC',
  },
  {
    id: 'cam-db-va-1',
    name: 'Fairfax Video I-66 E MM 57 (Fairfax, VA)',
    cleanName: 'I-66 E MM 57 Traffic Cam',
    location: 'Fairfax, VA',
    stateCode: 'VA',
    coordinates: [-77.306, 38.846],
    streamUrl: 'https://media-sfs8.vdotcameras.com:443/rtplive/FairfaxVideo031/playlist.m3u8',
    model: 'DEVICE',
    source: 'DATABASE',
    role: 'TRAFFIC',
  },
];

export const CURATED_FEATURED_CAMERAS: CameraData[] = RAW_CURATED_FEATURED_CAMERAS.map((c) =>
  finalizeCamera(c)
);

let inMemoryCameras: CameraData[] | null = null;
let fetchPromise: Promise<CameraData[]> | null = null;
let cachedFl511Cameras: CameraData[] = [];
let lastFl511FetchAt = 0;
const FL511_CACHE_TTL_MS = 10 * 60 * 1000;

export function isStreamInaccessible(streamUrl?: string): boolean {
  if (!streamUrl || typeof streamUrl !== 'string') return true;
  const url = streamUrl.trim().toLowerCase();

  if (!url.startsWith('http://') && !url.startsWith('https://')) return true;

  if (url.includes('hazcams.com')) return false;

  // DIVAS / Arcadis IVDS port-8200 streams require auth; images-dis.divas.cloud are public 200 JPEGs
  if (
    url.includes(':8200') ||
    url.includes('arcadis-ivds.com') ||
    (url.includes('divas.cloud') && !url.includes('images-dis.divas.cloud'))
  ) {
    return true;
  }

  // Known decommissioned/blocked DOT/relay feeds
  if (
    url.includes('navigator.dot.ga.gov') ||
    url.includes('actis.idrivearkansas.com') ||
    url.includes('cdn3.wowza.com') ||
    url.includes('earthcam.com') ||
    url.includes('iowadot.gov:8888') ||
    url.includes(':8888') ||
    url.includes('ncdot.gov:8887') ||
    url.includes(':8887') ||
    url.includes('oktraffic.org') ||
    url.includes('modot.org/tisvc') ||
    url.includes('video.dot.state.mn.us') ||
    url.includes('iowadotsfs')
  ) {
    return true;
  }

  if (
    url.includes('skyvdn.com') &&
    (url.includes('txdot') ||
      url.includes('/rtplive/tx_') ||
      /s7[0-9]\.us-east-1\.skyvdn\.com/.test(url) ||
      url.includes('token=') ||
      url.includes('auth='))
  ) {
    return true;
  }

  if (
    url.includes('/login') ||
    url.includes('/signin') ||
    url.includes('/weblogin') ||
    url.includes('/auth/login') ||
    url.includes('require-auth') ||
    url.includes('password')
  ) {
    return true;
  }

  return false;
}

function parseLocationDetails(
  name: string,
  coords: [number, number] = [0, 0]
): { cleanName: string; location: string; stateCode: string } {
  let cleanName = name || '';
  let location = 'United States';
  let stateCode = '';

  cleanName = cleanName.replace(/\s*\(\s*null\s*\)/gi, '').replace(/\bnull\b/gi, '').trim();

  const matchParen = cleanName.match(/\(([^)]+)\)$/);
  if (matchParen) {
    const inside = matchParen[1].trim();
    cleanName = cleanName.replace(/\s*\([^)]+\)$/, '').trim();
    const parts = inside.split(',').map((p) => p.trim());

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.length === 2 && US_STATES[p.toUpperCase()]) {
        stateCode = p.toUpperCase();
        const otherPart = parts.find((_, idx) => idx !== i && _.length > 0 && _.toLowerCase() !== 'null');
        location = otherPart ? `${otherPart}, ${stateCode}` : `${US_STATES[stateCode]}, USA`;
        break;
      }
      for (const [code, fullName] of Object.entries(US_STATES)) {
        if (p.toLowerCase() === fullName.toLowerCase()) {
          stateCode = code;
          const otherPart = parts.find((_, idx) => idx !== i && _.length > 0 && _.toLowerCase() !== 'null');
          location = otherPart ? `${otherPart}, ${code}` : `${fullName}, USA`;
          break;
        }
      }
      if (stateCode) break;
    }

    if (!stateCode && inside.toLowerCase() !== 'null') {
      location = inside;
    }
  }

  cleanName = cleanName.replace(/\s*\([^)]*\)/g, '').trim();

  if (!stateCode) {
    for (const [code, fullName] of Object.entries(US_STATES)) {
      const reg = new RegExp(`(\\b${code}\\b|\\b${fullName}\\b)`, 'i');
      if (reg.test(name)) {
        stateCode = code;
        if (location === 'United States') {
          location = fullName;
        }
        break;
      }
    }
  }

  if (!stateCode && coords && (coords[0] !== 0 || coords[1] !== 0)) {
    const [lng, lat] = coords;
    if (lat >= 24.0 && lat <= 31.1 && lng >= -87.7 && lng <= -79.8) {
      stateCode = 'FL';
      location = 'Florida, USA';
    } else if (lat >= 32.5 && lat <= 42.0 && lng >= -124.5 && lng <= -114.1) {
      stateCode = 'CA';
      location = 'California, USA';
    } else if (lat >= 36.5 && lat <= 39.5 && lng >= -83.7 && lng <= -75.2) {
      stateCode = 'VA';
      location = 'Virginia, USA';
    } else if (lat >= 36.9 && lat <= 41.0 && lng >= -109.1 && lng <= -102.0) {
      stateCode = 'CO';
      location = 'Colorado, USA';
    } else if (lat >= 38.4 && lat <= 39.85 && lng >= -75.8 && lng <= -75.0) {
      stateCode = 'DE';
      location = 'Delaware, USA';
    }
  }

  if (stateCode) {
    const stateName = US_STATES[stateCode] || '';
    cleanName = cleanName.replace(new RegExp(`\\s*[-–—]\\s*[^,]+,\\s*(${stateCode}|${stateName})$`, 'i'), '').trim();
    cleanName = cleanName.replace(new RegExp(`\\s*[-–—]\\s*(${stateCode}|${stateName})$`, 'i'), '').trim();
  }

  cleanName = cleanName.replace(/[-–—]\s*$/, '').trim();
  if (!cleanName) {
    cleanName = name.replace(/\s*\([^)]*\)/g, '').replace(/\bnull\b/gi, '').trim() || name;
  }

  if (location.toLowerCase().includes('null')) {
    location = stateCode ? `${US_STATES[stateCode] || stateCode}, USA` : 'United States';
  }

  return { cleanName, location, stateCode };
}

interface ArcGisFl511Feature {
  attributes?: {
    ID?: string | number;
    DESCRIPT?: string;
    COUNTY?: string;
    HIGHWAY?: string;
    DIRECTION?: string;
    LATITUDE?: number;
    LONGITUDE?: number;
    IMAGE?: string;
  };
  geometry?: {
    x?: number;
    y?: number;
  };
}

function normalizeFl511Features(
  features: ArcGisFl511Feature[],
  favorites: Set<string>,
  inaccessible: Set<string>
): CameraData[] {
  const results: CameraData[] = [];
  for (const feat of features) {
    const attr = feat.attributes;
    if (!attr) continue;
    let streamUrl = (attr.IMAGE || '').trim();
    if (!streamUrl) continue;

    // Normalize any legacy port-8200 DIVAS urls to public images-dis.divas.cloud JPEG endpoint
    const divasMatch = streamUrl.match(/divas\.cloud.*\/chan-([0-9]+)_[a-z0-9]+/i);
    if (divasMatch) {
      streamUrl = `https://images-dis.divas.cloud/DGI/chan-${divasMatch[1]}_h.jpg`;
    }

    if (isStreamInaccessible(streamUrl)) continue;

    const lng = typeof attr.LONGITUDE === 'number' ? attr.LONGITUDE : feat.geometry?.x;
    const lat = typeof attr.LATITUDE === 'number' ? attr.LATITUDE : feat.geometry?.y;
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      isNaN(lat) ||
      isNaN(lng) ||
      lat < 24.0 ||
      lat > 31.2 ||
      lng < -88.0 ||
      lng > -79.5
    ) {
      continue;
    }

    const descript = (attr.DESCRIPT || '').trim();
    const highway = (attr.HIGHWAY || '').trim();
    const county = (attr.COUNTY || '').trim();
    const direction = (attr.DIRECTION || '').trim();
    const cleanName = descript || (highway ? `${highway} ${direction}`.trim() : `FL511 Camera #${attr.ID || ''}`);
    const location = county ? `${county} County, FL` : 'Florida, USA';
    const rawId = attr.ID ? `fl511-${String(attr.ID).trim()}` : `fl511-${hashStreamKey(streamUrl)}`;

    if (inaccessible.has(rawId)) continue;

    results.push(
      finalizeCamera(
        {
          id: rawId,
          name: `${cleanName} (${location})`,
          cleanName,
          location,
          stateCode: 'FL',
          county: county || undefined,
          highway: highway || undefined,
          direction: direction || undefined,
          coordinates: [lng, lat],
          streamUrl,
          model: 'DEVICE',
          source: 'FL511',
          role: 'TRAFFIC',
        },
        favorites
      )
    );
  }
  return results;
}

async function queryFl511Batch(whereClause: string, offset = 0, limit = 2000): Promise<{
  features: ArcGisFl511Feature[];
  exceededTransferLimit: boolean;
}> {
  const params = new URLSearchParams({
    where: whereClause,
    outFields: 'ID,DESCRIPT,COUNTY,HIGHWAY,DIRECTION,LATITUDE,LONGITUDE,IMAGE',
    f: 'json',
    resultRecordCount: String(limit),
    resultOffset: String(offset),
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${FL511_ARCGIS_QUERY_URL}?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`FL511 HTTP ${res.status}`);
    }
    const data = await res.json();
    return {
      features: Array.isArray(data?.features) ? data.features : [],
      exceededTransferLimit: Boolean(data?.exceededTransferLimit),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchCentralFl511Cameras(
  favorites: Set<string>,
  inaccessible: Set<string>
): Promise<CameraData[]> {
  const countyList = Array.from(CENTRAL_FL_COUNTIES)
    .map((c) => `'${c.charAt(0) + c.slice(1).toLowerCase().replace(/ river/i, ' River')}'`)
    .join(',');
  const where = `COUNTY IN (${countyList}) AND IMAGE LIKE 'https://%'`;
  const batch = await queryFl511Batch(where, 0, 2000);
  return normalizeFl511Features(batch.features, favorites, inaccessible);
}

async function fetchAllFl511Cameras(
  favorites: Set<string>,
  inaccessible: Set<string>
): Promise<CameraData[]> {
  const all: CameraData[] = [];
  let offset = 0;
  const pageSize = 2000;
  for (let page = 0; page < 4; page++) {
    const batch = await queryFl511Batch("IMAGE LIKE 'https://%'", offset, pageSize);
    if (batch.features.length === 0) break;
    all.push(...normalizeFl511Features(batch.features, favorites, inaccessible));
    if (!batch.exceededTransferLimit && batch.features.length < pageSize) break;
    offset += batch.features.length;
  }
  return all;
}

function mergeCameraLists(
  relayList: CameraData[],
  fl511List: CameraData[],
  favorites: Set<string>,
  inaccessible: Set<string>
): CameraData[] {
  const combined: CameraData[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();

  const pushUnique = (cam: CameraData) => {
    if (!cam.streamUrl || inaccessible.has(cam.id)) return;
    if (seenIds.has(cam.id) || seenUrls.has(cam.streamUrl)) return;
    seenIds.add(cam.id);
    seenUrls.add(cam.streamUrl);
    combined.push(finalizeCamera(cam, favorites));
  };

  // 1. Live relay cameras FIRST (so live active chasers, WeatherWise, MaxVelocity, CyclonePort, WeatherFront appear with live GPS!)
  for (const cam of relayList) {
    pushUnique(cam);
  }

  // 2. Live FL511 DOT cameras (Central Florida prioritized before outer districts)
  for (const cam of fl511List) {
    pushUnique(cam);
  }

  // 3. Verified Curated Fixed Coastal/Central-FL/Tower Fallbacks
  for (const cam of CURATED_FEATURED_CAMERAS) {
    pushUnique(cam);
  }

  // 4. Verified 212 HazCams severe weather towers
  for (const hzCam of HAZCAMS_TOWER_CAMERAS) {
    pushUnique({
      ...hzCam,
      role: 'TOWER',
    });
  }

  return combined;
}

export interface FetchCamerasOptions {
  force?: boolean;
  onProgress?: (loaded: number) => void;
  onProgressiveUpdate?: (cameras: CameraData[]) => void;
}

export async function fetchCameras(
  optionsOrProgress?: FetchCamerasOptions | ((loaded: number) => void)
): Promise<CameraData[]> {
  const options: FetchCamerasOptions =
    typeof optionsOrProgress === 'function'
      ? { onProgress: optionsOrProgress }
      : optionsOrProgress || {};

  const { force = false, onProgress, onProgressiveUpdate } = options;

  if (!force && inMemoryCameras && inMemoryCameras.length > 0) {
    return inMemoryCameras;
  }

  if (fetchPromise) {
    return fetchPromise;
  }

  fetchPromise = (async () => {
    const favorites = getFavoriteIds();
    const inaccessible = getInaccessibleIds();

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 18000);

      // Fetch live relay AND Central FL FL511 cameras concurrently
      const relayPromise = fetch(API_ENDPOINT, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      })
        .then(async (res) => {
          clearTimeout(timeoutId);
          if (!res.ok) throw new Error(`Relay HTTP ${res.status}`);
          return res.json();
        })
        .catch((err) => {
          clearTimeout(timeoutId);
          console.warn('Relay API fetch failed:', err);
          return null;
        });

      const shouldRefreshFl511 =
        cachedFl511Cameras.length === 0 || Date.now() - lastFl511FetchAt > FL511_CACHE_TTL_MS;

      const centralFlPromise = shouldRefreshFl511
        ? fetchCentralFl511Cameras(favorites, inaccessible).catch((err) => {
            console.warn('Central FL511 stage 1 fetch failed:', err);
            return [] as CameraData[];
          })
        : Promise.resolve(cachedFl511Cameras);

      const [geoJson, flStage1] = await Promise.all([relayPromise, centralFlPromise]);

      // Parse live relay features (Chasers, CyclonePort, WeatherFront, etc.)
      let relayCameras: CameraData[] = [];
      if (geoJson && Array.isArray(geoJson.features)) {
        const features: CameraFeature[] = geoJson.features;
        for (let index = 0; index < features.length; index++) {
          const feat = features[index];
          let streamUrl = (feat.properties?.stream_url || '').trim();

          const divasMatch = streamUrl.match(/divas\.cloud.*\/chan-([0-9]+)_[a-z0-9]+/i);
          if (divasMatch) {
            streamUrl = `https://images-dis.divas.cloud/DGI/chan-${divasMatch[1]}_h.jpg`;
          }

          if (isStreamInaccessible(streamUrl)) continue;

          const coords: [number, number] = feat.geometry?.coordinates || [0, 0];
          const rawName = feat.properties?.name || `Camera #${index + 1}`;
          let { cleanName, location, stateCode } = parseLocationDetails(rawName, coords);
          if (!stateCode && (streamUrl.includes('images-dis.divas.cloud') || /\bFL\b/.test(rawName))) {
            stateCode = 'FL';
            if (location === 'United States') location = 'Florida, USA';
          }

          // Deterministic ID from streamUrl so moving chasers keep identity across 60s syncs
          const id = `cam-${hashStreamKey(streamUrl)}`;
          const rawSource = feat.properties?.source || 'DATABASE';
          const model = feat.properties?.model || 'DEVICE';
          const rawKey = normalizeSourceKey(rawSource);

          let source = rawSource;
          if (
            rawKey === 'MV' ||
            rawKey === 'MAXVELOCITY' ||
            rawKey === 'MAX_VELOCITY' ||
            streamUrl.toLowerCase().includes('maxvelocitywx.com')
          ) {
            // MaxVelocity storm chasers are identified as WeatherFront
            source = 'WEATHERFRONT';
          } else if (
            (rawKey === 'WEATHERFRONT' || rawKey === 'WEATHER_FRONT' || rawKey === 'DATABASE') &&
            model.trim().toUpperCase() !== 'USER'
          ) {
            // Relay tags standard state DOT/511 feeds as WEATHERFRONT — resolve actual DOT/511 agency
            source = inferTrafficAgencyKey(streamUrl, stateCode);
          }

          relayCameras.push(
            finalizeCamera(
              {
                id,
                name: rawName,
                cleanName: cleanName || rawName,
                location,
                stateCode,
                coordinates: coords,
                streamUrl,
                model,
                source,
              },
              favorites
            )
          );
        }
      } else if (inMemoryCameras && inMemoryCameras.length > 0) {
        // Preserve previous relay cameras if transient relay outage occurs during a 60s background sync
        relayCameras = inMemoryCameras.filter(
          (c) =>
            !c.id.startsWith('fl511-') &&
            !c.id.startsWith('hazcam-') &&
            !CURATED_FEATURED_CAMERAS.some((cur) => cur.id === c.id)
        );
      }

      if (shouldRefreshFl511 && flStage1.length > 0) {
        cachedFl511Cameras = flStage1;
      }

      const initialCombined = mergeCameraLists(
        relayCameras,
        cachedFl511Cameras,
        favorites,
        inaccessible
      );

      inMemoryCameras = initialCombined;
      onProgress?.(initialCombined.length);

      // Stage 2: Load full statewide FL511 cameras asynchronously in the background if cache expired
      if (shouldRefreshFl511) {
        fetchAllFl511Cameras(favorites, inaccessible)
          .then((allFl) => {
            if (allFl.length === 0) return;
            lastFl511FetchAt = Date.now();
            // Sort Central Florida cameras first before statewide cameras
            const central: CameraData[] = [];
            const otherFl: CameraData[] = [];
            for (const c of allFl) {
              if (isCentralFloridaCamera(c)) central.push(c);
              else otherFl.push(c);
            }
            cachedFl511Cameras = [...central, ...otherFl];
            const fullCombined = mergeCameraLists(
              relayCameras,
              cachedFl511Cameras,
              getFavoriteIds(),
              getInaccessibleIds()
            );
            inMemoryCameras = fullCombined;
            onProgress?.(fullCombined.length);
            onProgressiveUpdate?.(fullCombined);
          })
          .catch((err) => {
            console.warn('Background full FL511 sync skipped:', err);
          });
      }

      return initialCombined;
    } catch (err) {
      console.warn('Failed to load camera feed from remote API, falling back to curated stations:', err);
      const fallbackList = mergeCameraLists([], cachedFl511Cameras, favorites, inaccessible);
      inMemoryCameras = fallbackList;
      return fallbackList;
    } finally {
      fetchPromise = null;
    }
  })();

  return fetchPromise;
}

export function getFavoriteIds(): Set<string> {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY_FAVORITES) ||
      localStorage.getItem(LEGACY_STORAGE_KEY_FAVORITES) ||
      localStorage.getItem('live_camera_matrix_favorites_v1');
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function toggleFavorite(cameraId: string): boolean {
  const current = getFavoriteIds();
  const willBeFav = !current.has(cameraId);
  if (willBeFav) {
    current.add(cameraId);
  } else {
    current.delete(cameraId);
  }
  try {
    localStorage.setItem(STORAGE_KEY_FAVORITES, JSON.stringify(Array.from(current)));
  } catch (e) {
    console.error('Failed saving favorites to localStorage', e);
  }
  return willBeFav;
}

export function getInaccessibleIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_INACCESSIBLE);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    const valid = (Array.isArray(arr) ? arr : []).filter(
      (id: string) => !id.startsWith('hazcam-') && !id.startsWith('haz-') && !id.startsWith('fl511-')
    );
    return new Set(valid);
  } catch {
    return new Set();
  }
}

export function markCameraInaccessible(cameraId: string): void {
  if (cameraId.startsWith('hazcam-') || cameraId.startsWith('haz-') || cameraId.startsWith('fl511-')) {
    return;
  }
  try {
    const current = getInaccessibleIds();
    current.add(cameraId);
    localStorage.setItem(STORAGE_KEY_INACCESSIBLE, JSON.stringify(Array.from(current)));
    if (inMemoryCameras) {
      inMemoryCameras = inMemoryCameras.filter((c) => c.id !== cameraId);
    }
  } catch (e) {
    console.error('Failed marking camera inaccessible', e);
  }
}

export function filterCameras(
  cameras: CameraData[],
  query: string,
  source: string,
  selectedState: string,
  favoritesOnly: boolean = false
): CameraData[] {
  const q = query.trim().toLowerCase();
  const favs = favoritesOnly ? getFavoriteIds() : null;
  const inaccessible = getInaccessibleIds();

  return cameras.filter((cam) => {
    if (inaccessible.has(cam.id)) {
      return false;
    }

    if (favoritesOnly && (!cam.isFavorite && !favs?.has(cam.id))) {
      return false;
    }

    if (source !== 'ALL' && source !== 'FAVORITES') {
      const role = getCameraRole(cam);
      if (source === 'RADAR_OMEGA') {
        if (role !== 'TOWER') return false;
      } else if (source === 'WEATHER_WISE') {
        if (role !== 'CHASER') return false;
      } else if (source === 'DATABASE') {
        if (role !== 'TRAFFIC') return false;
      } else if (cam.source !== source) {
        return false;
      }
    }

    if (selectedState === 'CFL') {
      if (!isCentralFloridaCamera(cam)) return false;
    } else if (selectedState && cam.stateCode?.toUpperCase() !== selectedState.toUpperCase()) {
      return false;
    }

    if (!q) return true;

    if (cam.searchText) {
      return cam.searchText.includes(q);
    }

    return (
      cam.name.toLowerCase().includes(q) ||
      cam.cleanName.toLowerCase().includes(q) ||
      cam.location.toLowerCase().includes(q) ||
      cam.source.toLowerCase().includes(q) ||
      cam.model.toLowerCase().includes(q)
    );
  });
}
