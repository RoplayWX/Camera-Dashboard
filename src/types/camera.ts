export interface CameraFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number]; // [longitude, latitude]
  };
  properties: {
    name: string;
    stream_url: string;
    model: 'USER' | 'DEVICE' | string;
    source: string;
  };
}

export type CameraRole = 'CHASER' | 'TOWER' | 'TRAFFIC';

export interface CameraData {
  id: string;
  name: string;
  cleanName: string;
  location: string;
  stateCode: string;
  coordinates: [number, number]; // [longitude, latitude]
  streamUrl: string;
  fallbackSnapshotUrl?: string;
  model: string;
  source: string;
  role?: CameraRole;
  county?: string;
  highway?: string;
  direction?: string;
  searchText?: string;
  isFavorite?: boolean;
}

export type ViewMode = 'focus' | 'grid-2x2' | 'grid-3x3' | 'map';

export type CameraSourceFilter = 'ALL' | 'RADAR_OMEGA' | 'WEATHER_WISE' | 'DATABASE' | 'FAVORITES';

export type StreamFormatFilter = 'ALL' | 'HLS' | 'SNAPSHOT';

export interface WallPreset {
  id: string;
  name: string;
  layout?: 'grid-2x2' | 'grid-3x3';
  cameraIds: (string | null)[];
  createdAt: number;
}

export function isSnapshotUrl(streamUrl?: string): boolean {
  if (!streamUrl) return false;
  const lower = streamUrl.toLowerCase();
  return (
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.includes('.jpg?') ||
    lower.includes('.jpeg?') ||
    lower.includes('.png?') ||
    lower.includes('.jpg&') ||
    lower.includes('.jpeg&')
  );
}

export interface PTZState {
  zoom: number; // 1.0 to 4.0
  panX: number; // -100 to 100%
  panY: number; // -100 to 100%
  brightness: number; // 60 to 160
  contrast: number; // 60 to 160
  nightVision: 'off' | 'mono' | 'blue' | 'flir';
  aspectRatio: '16:9' | '4:3' | 'fill';
}

export interface CapturedSnapshot {
  id: string;
  timestamp: number;
  cameraName: string;
  coordinates: [number, number];
  dataUrl: string;
  source: string;
}

export function normalizeSourceKey(source?: string): string {
  return (source || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
}

export function inferTrafficAgencyKey(streamUrl?: string, stateCode?: string): string {
  const url = (streamUrl || '').toLowerCase();
  if (url.includes('deldot.gov')) return 'DELDOT';
  if (url.includes('iowadot.gov')) return 'IOWADOT';
  if (url.includes('sha.maryland.gov')) return 'MDOT_CHART';
  if (url.includes('nysdot.skyvdn.com')) return 'NYSDOT';
  if (url.includes('images-dis.divas.cloud') || url.includes('fl511.com')) return 'FL511';
  if (url.includes('cotrip.org')) return 'COTRIP';
  if (url.includes('vdotcameras.com')) return 'VDOT';
  if (url.includes('511ga.org')) return 'GDOT';
  if (url.includes('dot.ca.gov')) return 'CALTRANS';
  if (url.includes('511')) return 'DOT_511';
  if (stateCode && stateCode.trim().length === 2) {
    return `${stateCode.trim().toUpperCase()}_DOT`;
  }
  return 'TRAFFIC_DOT';
}

export function getSourceDisplayName(sourceOrCam: string | Partial<CameraData>): string {
  const isObj = typeof sourceOrCam === 'object' && sourceOrCam !== null;
  const rawSource = isObj ? sourceOrCam.source || '' : sourceOrCam || '';
  const streamUrl = isObj ? (sourceOrCam.streamUrl || '').toLowerCase() : '';
  const stateCode = isObj ? (sourceOrCam.stateCode || '').trim().toUpperCase() : '';
  const key = normalizeSourceKey(rawSource);

  // MaxVelocity storm chasers -> identified as WeatherFront
  if (
    key === 'MV' ||
    key === 'MAXVELOCITY' ||
    key === 'MAX_VELOCITY' ||
    streamUrl.includes('maxvelocitywx.com')
  ) {
    return 'WeatherFront';
  }

  // Specific state DOT / 511 agencies (never mislabeled as "WeatherFront DOT")
  if (key === 'DELDOT' || key === 'DELAWARE_DOT' || streamUrl.includes('deldot.gov')) {
    return 'Delaware DOT';
  }
  if (key === 'IOWADOT' || key === 'IOWA_DOT' || streamUrl.includes('iowadot.gov')) {
    return 'Iowa DOT';
  }
  if (key === 'MDOT_CHART' || key === 'CHART' || streamUrl.includes('sha.maryland.gov')) {
    return 'MDOT CHART';
  }
  if (key === 'NYSDOT' || streamUrl.includes('nysdot.skyvdn.com')) {
    return 'NYSDOT 511';
  }
  if (key === 'FL511' || key === 'FDOT' || streamUrl.includes('divas.cloud') || streamUrl.includes('fl511.com')) {
    return 'FL511 DOT';
  }
  if (key === 'COTRIP' || streamUrl.includes('cotrip.org')) {
    return 'COtrip DOT';
  }
  if (key === 'VDOT' || streamUrl.includes('vdotcameras.com')) {
    return 'VDOT 511';
  }
  if (key === 'GDOT' || streamUrl.includes('511ga.org')) {
    return 'Georgia 511';
  }
  if (key === 'CALTRANS' || streamUrl.includes('dot.ca.gov')) {
    return 'Caltrans DOT';
  }

  switch (key) {
    case 'RADAR_OMEGA':
    case 'RADAROMEGA':
      return 'RadarOmega';
    case 'HAZCAMS':
      return 'HazCams';
    case 'CYLONEPORT':
    case 'CYCLONEPORT':
    case 'CYCLONE_PORT':
      return 'CyclonePort';
    case 'WEATHER_WISE':
    case 'WEATHERWISE':
      return 'WeatherWise';
    case 'WEATHERFRONT':
    case 'WEATHER_FRONT': {
      // If a legacy/traffic record somehow still carries WEATHERFRONT, show its DOT label, not WeatherFront
      if (isObj && getCameraRole(sourceOrCam) === 'TRAFFIC') {
        return stateCode ? `${stateCode} DOT` : 'Traffic DOT';
      }
      return 'WeatherFront';
    }
    case 'DOT_511':
      return '511 DOT';
    case 'TRAFFIC_DOT':
    case 'DATABASE':
      return stateCode ? `${stateCode} DOT` : 'Traffic DOT';
    default:
      if (key.endsWith('_DOT')) {
        return key.replace(/_/g, ' ');
      }
      return rawSource ? rawSource.replace(/_/g, ' ') : 'Live Feed';
  }
}

/**
 * Canonical role classifier for every camera across the app.
 * Prevents WeatherWise, RadarOmega USER chasers, and WeatherFront (MaxVelocity) chasers
 * from being misclassified as Traffic Cameras, while keeping state DOT/511 feeds as Traffic.
 */
export function getCameraRole(cam: Partial<CameraData>): CameraRole {
  if (cam.role === 'CHASER' || cam.role === 'TOWER' || cam.role === 'TRAFFIC') {
    return cam.role;
  }

  const sourceKey = normalizeSourceKey(cam.source);
  const modelKey = (cam.model || '').trim().toUpperCase();
  const url = (cam.streamUrl || '').toLowerCase();
  const clean = (cam.cleanName || cam.name || '').toLowerCase();

  // 1. Mobile Storm Chasers (WeatherWise, WeatherFront/MaxVelocity, RadarOmega USER feeds, LiveStormChasing)
  if (
    modelKey === 'USER' ||
    sourceKey === 'WEATHER_WISE' ||
    sourceKey === 'WEATHERWISE' ||
    sourceKey === 'MV' ||
    sourceKey === 'MAXVELOCITY' ||
    sourceKey === 'MAX_VELOCITY' ||
    sourceKey === 'CHASER' ||
    sourceKey === 'STORM_CHASER' ||
    sourceKey === 'LIVESTORMCHASING' ||
    url.includes('weatherwise.app') ||
    url.includes('maxvelocitywx.com') ||
    url.includes('/chaser/') ||
    url.includes('livestormchasing') ||
    clean.includes('storm chaser') ||
    clean.includes('tornado paigeyy') ||
    clean.includes('connor croff')
  ) {
    return 'CHASER';
  }

  // 2. Fixed Weather & Coastal Observation Towers (HazCams, RadarOmega DEVICE/TOWER, CyclonePort)
  if (
    modelKey === 'TOWER' ||
    sourceKey === 'HAZCAMS' ||
    sourceKey === 'RADAR_OMEGA' ||
    sourceKey === 'RADAROMEGA' ||
    sourceKey === 'CYLONEPORT' ||
    sourceKey === 'CYCLONEPORT' ||
    sourceKey === 'CYCLONE_PORT' ||
    sourceKey === 'TOWER' ||
    url.includes('hazcams.com') ||
    url.includes('radaromega.com') ||
    url.includes('cycloneport')
  ) {
    return 'TOWER';
  }

  // 3. Highway & Traffic DOT Cameras (FL511, DelDOT, IowaDOT, MDOT, NYSDOT, etc.)
  return 'TRAFFIC';
}

export function isChaser(cam: Partial<CameraData>): boolean {
  return getCameraRole(cam) === 'CHASER';
}

export function isTower(cam: Partial<CameraData>): boolean {
  return getCameraRole(cam) === 'TOWER';
}

export function isTraffic(cam: Partial<CameraData>): boolean {
  return getCameraRole(cam) === 'TRAFFIC';
}

export function getSourceBadgeStyle(cam: Partial<CameraData>): {
  bg: string;
  text: string;
  border: string;
  dot: string;
  label: string;
  hex: string;
} {
  const role = getCameraRole(cam);

  if (role === 'CHASER') {
    return {
      bg: 'bg-blue-950/70',
      text: 'text-blue-300',
      border: 'border-blue-500/80',
      dot: 'bg-blue-400',
      label: 'Storm Chaser',
      hex: '#3b82f6',
    };
  }

  if (role === 'TOWER') {
    return {
      bg: 'bg-emerald-950/70',
      text: 'text-emerald-300',
      border: 'border-emerald-500/80',
      dot: 'bg-emerald-400',
      label: 'Tower Camera',
      hex: '#10b981',
    };
  }

  return {
    bg: 'bg-amber-950/70',
    text: 'text-amber-300',
    border: 'border-amber-500/80',
    dot: 'bg-amber-400',
    label: 'Traffic Camera',
    hex: '#f59e0b',
  };
}
