import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import 'leaflet.markercluster';
import { CameraData, getCameraRole, getSourceBadgeStyle } from '../types/camera';
import { isCentralFloridaCamera } from '../services/cameraService';
import { WeatherWarning, WarningCategory, ALL_WARNING_CATEGORIES } from '../types/weatherWarning';
import {
  findNearbyCamerasForWarning,
  findCameraIdsNearAnyWarning,
  getWarningGeometryBounds,
  getWarningPriority,
  WARNING_STYLES,
} from '../services/weatherWarningService';
import { WeatherWarningPanel } from './WeatherWarningPanel';
import { motion, AnimatePresence } from 'motion/react';
import { Radio, AlertTriangle, List, X, Clock, MapPin, RefreshCw } from 'lucide-react';

interface CameraMapProps {
  cameras: CameraData[];
  selectedCamera: CameraData | null;
  selectedState?: string;
  warnings: WeatherWarning[];
  warningsStatus?: 'loading' | 'ok' | 'error';
  warningsError?: string | null;
  onRetryWarnings?: () => void;
  onSelectCamera: (cam: CameraData) => void;
  onAddToGrid?: (cam: CameraData) => void;
  onLoadCamerasToWall?: (cams: CameraData[], targetLayout: 'grid-2x2' | 'grid-3x3') => void;
  className?: string;
}

const REGION_PRESETS = [
  { name: 'National', center: [39.0, -96.0] as [number, number], zoom: 4 },
  { name: 'Central FL', center: [28.5383, -81.3792] as [number, number], zoom: 9 },
  { name: 'Florida', center: [27.9, -81.8] as [number, number], zoom: 7 },
  { name: 'Southeast', center: [32.8, -83.6] as [number, number], zoom: 6 },
  { name: 'Midwest', center: [41.5, -87.6] as [number, number], zoom: 6 },
  { name: 'Southwest', center: [33.5, -105.0] as [number, number], zoom: 6 },
  { name: 'Northeast', center: [42.0, -73.5] as [number, number], zoom: 6 },
  { name: 'West Coast', center: [37.0, -120.0] as [number, number], zoom: 6 },
];

const MAP_STATE_STORAGE_KEY = 'camera_dashboard_map_state_v1';

interface SavedMapState {
  center: [number, number];
  zoom: number;
  showRadar: boolean;
  showWarnings: boolean;
  showAlertsDrawer: boolean;
  onlyNearAlerts: boolean;
  feedType: 'ALL' | 'DATABASE' | 'RADAR_OMEGA' | 'WEATHER_WISE';
  enabledCategories: WarningCategory[];
  selectedWarningId: string | null;
}

const DEFAULT_MAP_STATE: SavedMapState = {
  center: [39.0, -96.0],
  zoom: 4,
  showRadar: true,
  showWarnings: true,
  showAlertsDrawer: false,
  onlyNearAlerts: false,
  feedType: 'ALL',
  enabledCategories: [...ALL_WARNING_CATEGORIES],
  selectedWarningId: null,
};

function loadSavedMapState(): SavedMapState {
  try {
    const raw = localStorage.getItem(MAP_STATE_STORAGE_KEY);
    if (!raw) return DEFAULT_MAP_STATE;
    const parsed = JSON.parse(raw);
    const validCenter =
      Array.isArray(parsed?.center) &&
      parsed.center.length === 2 &&
      Number.isFinite(parsed.center[0]) &&
      Number.isFinite(parsed.center[1])
        ? ([parsed.center[0], parsed.center[1]] as [number, number])
        : DEFAULT_MAP_STATE.center;
    const validZoom =
      typeof parsed?.zoom === 'number' && Number.isFinite(parsed.zoom) && parsed.zoom >= 2 && parsed.zoom <= 18
        ? parsed.zoom
        : DEFAULT_MAP_STATE.zoom;
    const validFeedType =
      parsed?.feedType === 'ALL' ||
      parsed?.feedType === 'DATABASE' ||
      parsed?.feedType === 'RADAR_OMEGA' ||
      parsed?.feedType === 'WEATHER_WISE'
        ? parsed.feedType
        : DEFAULT_MAP_STATE.feedType;
    const validCategories = Array.isArray(parsed?.enabledCategories)
      ? parsed.enabledCategories.filter((c: unknown): c is WarningCategory =>
          ALL_WARNING_CATEGORIES.includes(c as WarningCategory)
        )
      : DEFAULT_MAP_STATE.enabledCategories;

    return {
      center: validCenter,
      zoom: validZoom,
      showRadar: typeof parsed?.showRadar === 'boolean' ? parsed.showRadar : DEFAULT_MAP_STATE.showRadar,
      showWarnings: typeof parsed?.showWarnings === 'boolean' ? parsed.showWarnings : DEFAULT_MAP_STATE.showWarnings,
      showAlertsDrawer:
        typeof parsed?.showAlertsDrawer === 'boolean'
          ? parsed.showAlertsDrawer
          : DEFAULT_MAP_STATE.showAlertsDrawer,
      onlyNearAlerts:
        typeof parsed?.onlyNearAlerts === 'boolean' ? parsed.onlyNearAlerts : DEFAULT_MAP_STATE.onlyNearAlerts,
      feedType: validFeedType,
      enabledCategories: validCategories.length > 0 || Array.isArray(parsed?.enabledCategories)
        ? validCategories
        : DEFAULT_MAP_STATE.enabledCategories,
      selectedWarningId:
        typeof parsed?.selectedWarningId === 'string' ? parsed.selectedWarningId : null,
    };
  } catch {
    return DEFAULT_MAP_STATE;
  }
}

function saveMapStatePatch(patch: Partial<SavedMapState>): void {
  try {
    const current = loadSavedMapState();
    localStorage.setItem(MAP_STATE_STORAGE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // ignore storage quota errors
  }
}

export const CameraMap: React.FC<CameraMapProps> = React.memo(({
  cameras,
  selectedCamera,
  selectedState,
  warnings,
  warningsStatus = 'ok',
  warningsError = null,
  onRetryWarnings,
  onSelectCamera,
  onAddToGrid,
  onLoadCamerasToWall,
  className = '',
}) => {
  const initialMapStateRef = useRef<SavedMapState | null>(null);
  if (!initialMapStateRef.current) {
    initialMapStateRef.current = loadSavedMapState();
  }
  const initialMapState = initialMapStateRef.current;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.MarkerClusterGroup | null>(null);
  const radarLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const warningsLayerRef = useRef<L.LayerGroup | null>(null);
  const regionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showRadar, setShowRadar] = useState(initialMapState.showRadar);
  const [showWarnings, setShowWarnings] = useState(initialMapState.showWarnings);
  const [showAlertsDrawer, setShowAlertsDrawer] = useState(initialMapState.showAlertsDrawer);
  const [onlyNearAlerts, setOnlyNearAlerts] = useState(initialMapState.onlyNearAlerts);
  const [feedType, setFeedType] = useState<'ALL' | 'DATABASE' | 'RADAR_OMEGA' | 'WEATHER_WISE'>(
    initialMapState.feedType
  );
  const [activeRegion, setActiveRegion] = useState<string | null>(null);
  const [enabledCategories, setEnabledCategories] = useState<Set<WarningCategory>>(
    () => new Set(initialMapState.enabledCategories)
  );

  // Weather Warnings Selection State
  const [selectedWarningId, setSelectedWarningId] = useState<string | null>(initialMapState.selectedWarningId);

  useEffect(() => {
    saveMapStatePatch({
      showRadar,
      showWarnings,
      showAlertsDrawer,
      onlyNearAlerts,
      feedType,
      enabledCategories: Array.from(enabledCategories),
      selectedWarningId,
    });
  }, [showRadar, showWarnings, showAlertsDrawer, onlyNearAlerts, feedType, enabledCategories, selectedWarningId]);

  useEffect(() => {
    return () => {
      if (regionTimerRef.current) clearTimeout(regionTimerRef.current);
    };
  }, []);

  // Region preset jump
  const handleRegionClick = useCallback((preset: typeof REGION_PRESETS[0]) => {
    setActiveRegion(preset.name);
    mapInstanceRef.current?.flyTo(preset.center, preset.zoom);

    if (regionTimerRef.current) clearTimeout(regionTimerRef.current);
    regionTimerRef.current = setTimeout(() => {
      setActiveRegion((curr) => (curr === preset.name ? null : curr));
    }, 1200);
  }, []);

  // Toggle warning category filter
  const toggleWarningCategory = useCallback((cat: WarningCategory) => {
    setEnabledCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  }, []);

  // Filtered active warnings (single source of truth for map polygons, counts, priority colors, and alerts drawer)
  const filteredWarnings = useMemo(() => {
    return warnings.filter((w) => enabledCategories.has(w.category));
  }, [warnings, enabledCategories]);

  // Sorted alerts for the Active Alerts Drawer (highest priority first, then soonest expiration)
  const sortedFilteredWarnings = useMemo(() => {
    return [...filteredWarnings].sort((a, b) => {
      const pDiff = getWarningPriority(b.category) - getWarningPriority(a.category);
      if (pDiff !== 0) return pDiff;
      const aExp = a.expires ? new Date(a.expires).getTime() : Infinity;
      const bExp = b.expires ? new Date(b.expires).getTime() : Infinity;
      return aExp - bExp;
    });
  }, [filteredWarnings]);

  // Per-category counts across all active warnings
  const categoryCounts = useMemo(() => {
    const map: Record<WarningCategory, number> = {
      EXTREME_WIND_WARNING: 0,
      TORNADO_WARNING: 0,
      TROPICAL_CYCLONE_WARNING: 0,
      SEVERE_THUNDERSTORM_WARNING: 0,
      FLASH_FLOOD_WARNING: 0,
      SPECIAL_MARINE_WARNING: 0,
    };
    for (const w of warnings) {
      map[w.category] = (map[w.category] || 0) + 1;
    }
    return map;
  }, [warnings]);

  // Fast lookup of cameras near any filtered warning polygon
  const nearWarningCameraIds = useMemo(() => {
    if (!showWarnings || filteredWarnings.length === 0) return new Set<string>();
    return findCameraIdsNearAnyWarning(filteredWarnings, cameras, 25);
  }, [filteredWarnings, cameras, showWarnings]);

  // Clear selection if warning expired, cancelled, or category was filtered out
  useEffect(() => {
    if (!selectedWarningId || warningsStatus === 'loading') return;
    if (warnings.length > 0 && !filteredWarnings.some((w) => w.id === selectedWarningId)) {
      setSelectedWarningId(null);
    }
  }, [filteredWarnings, selectedWarningId, warnings.length, warningsStatus]);

  // Counts for the HUD camera filter using canonical role classifier
  const counts = useMemo(() => {
    let traffic = 0;
    let towers = 0;
    let chasers = 0;

    const basePool =
      selectedState === 'CFL'
        ? cameras.filter((c) => isCentralFloridaCamera(c))
        : selectedState
        ? cameras.filter((c) => c.stateCode?.toUpperCase() === selectedState.toUpperCase())
        : cameras;

    for (const c of basePool) {
      const role = getCameraRole(c);
      if (role === 'CHASER') chasers++;
      else if (role === 'TOWER') towers++;
      else traffic++;
    }

    return {
      all: basePool.length,
      traffic,
      towers,
      chasers,
    };
  }, [cameras, selectedState]);

  // Currently selected warning
  const selectedWarning = useMemo(() => {
    if (!selectedWarningId) return null;
    return filteredWarnings.find((w) => w.id === selectedWarningId) || null;
  }, [filteredWarnings, selectedWarningId]);

  // Compute nearby cameras for the selected warning
  const nearbyCameras = useMemo(() => {
    if (!selectedWarning) return [];
    return findNearbyCamerasForWarning(selectedWarning, cameras, 25);
  }, [selectedWarning, cameras]);

  // Highest priority active warning in filtered dataset for dynamic badge coloring
  const highestPriorityWarning = useMemo(() => {
    if (filteredWarnings.length === 0) return null;
    let highest = filteredWarnings[0];
    let maxPriority = getWarningPriority(highest.category);
    for (let i = 1; i < filteredWarnings.length; i++) {
      const p = getWarningPriority(filteredWarnings[i].category);
      if (p > maxPriority) {
        maxPriority = p;
        highest = filteredWarnings[i];
      }
    }
    return highest;
  }, [filteredWarnings]);

  const alertWidgetStyle = useMemo(() => {
    if (!showWarnings || filteredWarnings.length === 0) {
      if (warningsStatus === 'error' && warnings.length === 0 && showWarnings) {
        return 'bg-red-950/60 border-red-700/70 text-red-300';
      }
      return 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white';
    }
    const cat = highestPriorityWarning?.category;
    if (cat === 'EXTREME_WIND_WARNING') return 'bg-fuchsia-950/90 border-fuchsia-500/90 text-fuchsia-300 shadow-md shadow-fuchsia-900/50';
    if (cat === 'TORNADO_WARNING') return 'bg-red-950/90 border-red-500/90 text-red-300 shadow-md shadow-red-900/50';
    if (cat === 'TROPICAL_CYCLONE_WARNING') return 'bg-pink-950/90 border-pink-500/90 text-pink-300 shadow-md shadow-pink-900/50';
    if (cat === 'SEVERE_THUNDERSTORM_WARNING') return 'bg-orange-950/90 border-orange-500/90 text-orange-300 shadow-md shadow-orange-900/50';
    if (cat === 'FLASH_FLOOD_WARNING') return 'bg-emerald-950/90 border-emerald-500/90 text-emerald-300 shadow-md shadow-emerald-900/50';
    if (cat === 'SPECIAL_MARINE_WARNING') return 'bg-amber-950/90 border-amber-500/90 text-amber-300 shadow-md shadow-amber-900/50';
    return 'bg-neutral-900 border-neutral-800 text-neutral-300';
  }, [showWarnings, filteredWarnings.length, highestPriorityWarning, warningsStatus, warnings.length]);

  // Focus map on a selected alert from the Active Alerts drawer
  const handleInspectWarningFromDrawer = useCallback((warning: WeatherWarning) => {
    setShowWarnings(true);
    setSelectedWarningId(warning.id);
    if (warning.geometry && mapInstanceRef.current) {
      const bounds = getWarningGeometryBounds(warning.geometry);
      if (bounds) {
        mapInstanceRef.current.fitBounds(
          [
            [bounds.minLat, bounds.minLng],
            [bounds.maxLat, bounds.maxLng],
          ],
          { padding: [80, 80], maxZoom: 9, animate: true }
        );
      }
    }
  }, []);

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: initialMapState.center,
      zoom: initialMapState.zoom,
      zoomControl: false,
      attributionControl: false,
    });

    // High-contrast Black and White base map using Esri World Dark Gray Canvas
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 16,
        attribution: '&copy; Esri, DeLorme, NAVTEQ',
        className: 'map-bw-tiles',
        zIndex: 1,
      }
    ).addTo(map);

    // Dark Gray Reference Overlay
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 16,
        attribution: '',
        className: 'map-bw-tiles',
        zIndex: 2,
      }
    ).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Create custom panes for weather warning polygons
    // warningsPane: zIndex 350 (beneath dimming overlay at 380)
    map.createPane('warningsPane');
    const warningsPane = map.getPane('warningsPane');
    if (warningsPane) warningsPane.style.zIndex = '350';

    // selectedWarningPane: zIndex 450 (above dimming overlay at 380)
    map.createPane('selectedWarningPane');
    const selectedWarningPane = map.getPane('selectedWarningPane');
    if (selectedWarningPane) selectedWarningPane.style.zIndex = '450';

    // Warning polygons layer group
    warningsLayerRef.current = L.layerGroup().addTo(map);

    // Deselect warning on clicking unoccupied map background
    map.on('click', () => {
      setSelectedWarningId(null);
    });

    // Marker cluster group for camera pins (tuned for 6,000+ pins at 60fps)
    markersLayerRef.current = L.markerClusterGroup({
      chunkedLoading: true,
      chunkInterval: 80,
      chunkDelay: 20,
      removeOutsideVisibleBounds: true,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 13,
      showCoverageOnHover: false,
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount();
        let bgStyle = 'background: rgba(30, 58, 138, 0.9); border: 2px solid #3b82f6; color: #93c5fd; box-shadow: 0 0 10px rgba(30, 58, 138, 0.6);';
        let diameter = 34;

        if (count >= 100) {
          bgStyle = 'background: rgba(37, 99, 235, 0.96); border: 2.5px solid #93c5fd; color: #ffffff; box-shadow: 0 0 20px rgba(59, 130, 246, 0.9);';
          diameter = 44;
        } else if (count >= 10) {
          bgStyle = 'background: rgba(29, 78, 216, 0.92); border: 2px solid #60a5fa; color: #ffffff; box-shadow: 0 0 14px rgba(59, 130, 246, 0.7);';
          diameter = 38;
        }

        return L.divIcon({
          html: `<div style="${bgStyle} width: ${diameter}px; height: ${diameter}px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-family: Montserrat, sans-serif; font-size: ${count >= 1000 ? '10px' : '11px'}; letter-spacing: -0.02em;">${count}</div>`,
          className: 'custom-blue-cluster',
          iconSize: L.point(diameter, diameter),
        });
      },
    }).addTo(map);

    mapInstanceRef.current = map;

    const persistViewport = () => {
      const c = map.getCenter();
      const z = map.getZoom();
      if (Number.isFinite(c.lat) && Number.isFinite(c.lng) && Number.isFinite(z)) {
        saveMapStatePatch({
          center: [c.lat, c.lng],
          zoom: z,
        });
      }
    };

    map.on('moveend zoomend', persistViewport);

    return () => {
      persistViewport();
      map.off('moveend zoomend', persistViewport);
      map.remove();
      mapInstanceRef.current = null;
      warningsLayerRef.current = null;
      markersLayerRef.current = null;
      radarLayerRef.current = null;
    };
  }, [initialMapState]);

  // Handle NEXRAD Weather Radar overlay
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!showRadar) {
      if (radarLayerRef.current) {
        map.removeLayer(radarLayerRef.current);
        radarLayerRef.current = null;
      }
      return;
    }

    if (!radarLayerRef.current) {
      radarLayerRef.current = L.tileLayer.wms(
        'https://mesonet.agron.iastate.edu/cgi-bin/wms/nexrad/n0r.cgi',
        {
          layers: 'nexrad-n0r',
          format: 'image/png',
          transparent: true,
          opacity: 0.72,
          zIndex: 10,
          attribution: '&copy; Iowa Environmental Mesonet / NWS NEXRAD',
        }
      ).addTo(map);
    }
  }, [showRadar]);

  // Render & Update Weather Warning Polygons using filteredWarnings (single source of truth)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = warningsLayerRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();

    if (!showWarnings || filteredWarnings.length === 0) return;

    for (const warning of filteredWarnings) {
      if (!warning.geometry || (warning.geometry.type !== 'Polygon' && warning.geometry.type !== 'MultiPolygon')) {
        continue;
      }
      const isSelected = selectedWarningId === warning.id;

      try {
        const geoLayer = L.geoJSON(warning.geometry, {
          pane: isSelected ? 'selectedWarningPane' : 'warningsPane',
          style: () => ({
            color: warning.color,
            weight: isSelected ? 4 : 2,
            opacity: isSelected ? 1 : 0.85,
            fillColor: warning.fillColor,
            fillOpacity: isSelected ? 0.45 : 0.22,
            className: isSelected ? 'selected-warning-polygon' : 'warning-polygon-interactive',
          }),
          onEachFeature: (_, layer) => {
            layer.on('click', (e) => {
              L.DomEvent.stopPropagation(e);
              setSelectedWarningId((curr) => (curr === warning.id ? null : warning.id));
            });
          },
        });

        layerGroup.addLayer(geoLayer);
      } catch (err) {
        console.error('Error drawing warning polygon', warning.id, err);
      }
    }
  }, [filteredWarnings, selectedWarningId, showWarnings]);

  const mapIcons = useMemo(() => ({
    chaser: L.divIcon({
      className: 'custom-type-pin',
      html: '<div style="width: 10px; height: 10px; border-radius: 50%; background: #3b82f6; border: 1.5px solid #000000; box-shadow: 0 0 6px rgba(59, 130, 246, 0.85);"></div>',
      iconSize: [10, 10],
    }),
    tower: L.divIcon({
      className: 'custom-type-pin',
      html: '<div style="width: 10px; height: 10px; border-radius: 50%; background: #10b981; border: 1.5px solid #000000; box-shadow: 0 0 6px rgba(16, 185, 129, 0.85);"></div>',
      iconSize: [10, 10],
    }),
    traffic: L.divIcon({
      className: 'custom-type-pin',
      html: '<div style="width: 9px; height: 9px; border-radius: 50%; background: #f59e0b; border: 1.5px solid #000000; box-shadow: 0 0 5px rgba(245, 158, 11, 0.6);"></div>',
      iconSize: [9, 9],
    }),
  }), []);

  // Active warning filter IDs ONLY when user toggled "Near Alerts" (prevents 60s NWS updates from rebuilding 6k pins!)
  const activeNearWarningFilter = useMemo(() => {
    if (!onlyNearAlerts || !showWarnings || filteredWarnings.length === 0) return null;
    return nearWarningCameraIds;
  }, [onlyNearAlerts, showWarnings, filteredWarnings.length, nearWarningCameraIds]);

  // Update Camera Markers
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();

    let targetPool =
      selectedState === 'CFL'
        ? cameras.filter((c) => isCentralFloridaCamera(c))
        : selectedState
        ? cameras.filter((c) => c.stateCode?.toUpperCase() === selectedState.toUpperCase())
        : cameras;

    if (activeNearWarningFilter) {
      targetPool = targetPool.filter((c) => activeNearWarningFilter.has(c.id));
    }

    if (feedType !== 'ALL') {
      if (feedType === 'RADAR_OMEGA') {
        targetPool = targetPool.filter((c) => getCameraRole(c) === 'TOWER');
      } else if (feedType === 'WEATHER_WISE') {
        targetPool = targetPool.filter((c) => getCameraRole(c) === 'CHASER');
      } else {
        targetPool = targetPool.filter((c) => getCameraRole(c) === 'TRAFFIC');
      }
    }

    const markersToAdd: L.Marker[] = [];

    for (let i = 0; i < targetPool.length; i++) {
      const cam = targetPool[i];
      const [lng, lat] = cam.coordinates;
      if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) continue;
      if (lat === 0 && lng === 0) continue;

      const role = getCameraRole(cam);
      const icon =
        role === 'CHASER'
          ? mapIcons.chaser
          : role === 'TOWER'
          ? mapIcons.tower
          : mapIcons.traffic;

      const marker = L.marker([lat, lng], { icon });

      marker.bindPopup(
        () => {
          const badgeStyle = getSourceBadgeStyle(cam);
          const badgeName = badgeStyle.label.toUpperCase();
          const badgeColor = badgeStyle.hex;
          const locationDisplay =
            cam.location && cam.location !== 'null' && cam.location.trim() !== '' ? cam.location : '';

          const popupContent = document.createElement('div');
          popupContent.className =
            'font-sans text-xs text-white p-3 min-w-[230px] bg-neutral-950 rounded-lg shadow-2xl border border-neutral-800';

          const headerRow = document.createElement('div');
          headerRow.style.cssText =
            'display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px;';

          const badgeEl = document.createElement('span');
          badgeEl.style.cssText = `font-size: 9px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: rgba(0,0,0,0.6); border: 1px solid ${badgeColor}; color: ${badgeColor}; letter-spacing: 0.05em; text-transform: uppercase;`;
          badgeEl.textContent = badgeName;
          headerRow.appendChild(badgeEl);

          if (cam.stateCode) {
            const stateEl = document.createElement('span');
            stateEl.style.cssText = 'font-size: 10px; color: #9ca3af; font-weight: 700;';
            stateEl.textContent = cam.stateCode;
            headerRow.appendChild(stateEl);
          }

          const titleEl = document.createElement('div');
          titleEl.style.cssText =
            'font-weight: 700; font-size: 13px; margin-bottom: 3px; color: #ffffff; line-height: 1.3;';
          titleEl.textContent = cam.cleanName;

          popupContent.appendChild(headerRow);
          popupContent.appendChild(titleEl);

          if (locationDisplay) {
            const locEl = document.createElement('div');
            locEl.style.cssText = 'color: #9ca3af; font-size: 11px; margin-bottom: 8px;';
            locEl.textContent = locationDisplay;
            popupContent.appendChild(locEl);
          }

          const btnRow = document.createElement('div');
          btnRow.style.cssText = 'display: flex; gap: 6px; margin-top: 8px;';

          const viewBtn = document.createElement('button');
          viewBtn.type = 'button';
          viewBtn.style.cssText =
            'flex: 1; padding: 6px 10px; background: #ffffff; color: #000000; border-radius: 4px; font-weight: 700; font-size: 11px; cursor: pointer;';
          viewBtn.textContent = 'MONITOR';
          viewBtn.addEventListener('click', () => onSelectCamera(cam));

          const gridBtn = document.createElement('button');
          gridBtn.type = 'button';
          gridBtn.style.cssText =
            'padding: 6px 10px; background: #262626; color: #ffffff; border-radius: 4px; font-weight: 700; font-size: 11px; cursor: pointer;';
          gridBtn.textContent = '+ WALL';
          gridBtn.addEventListener('click', () => onAddToGrid?.(cam));

          btnRow.appendChild(viewBtn);
          btnRow.appendChild(gridBtn);
          popupContent.appendChild(btnRow);

          return popupContent;
        },
        {
          closeButton: true,
          className: 'custom-clean-popup',
        }
      );

      markersToAdd.push(marker);
    }

    markersLayer.addLayers(markersToAdd);
  }, [cameras, selectedState, feedType, activeNearWarningFilter, mapIcons, onSelectCamera, onAddToGrid]);

  return (
    <div className={`relative w-full h-full bg-[#000000] overflow-hidden rounded-xl border border-neutral-800 ${className}`}>
      {/* Leaflet map container */}
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Map Dimming Overlay (z-index 380: above base tiles, radar, and unselected polygons; below selected polygon and markers) */}
      <div
        className="absolute inset-0 bg-black pointer-events-none transition-opacity duration-300 ease-in-out z-[380]"
        style={{ opacity: selectedWarning && showWarnings ? 0.40 : 0 }}
      />

      {/* Selected Warning & Nearby Cameras Drawer */}
      <AnimatePresence>
        {selectedWarning && showWarnings && (
          <WeatherWarningPanel
            warning={selectedWarning}
            nearbyCameras={nearbyCameras}
            onClose={() => setSelectedWarningId(null)}
            onSelectCamera={onSelectCamera}
            onAddToGrid={onAddToGrid}
            onLoadCamerasToWall={onLoadCamerasToWall}
          />
        )}
      </AnimatePresence>

      {/* Active Alerts List Drawer (Browse overlapping & zone-based alerts nationwide) */}
      <AnimatePresence>
        {showAlertsDrawer && !selectedWarning && (
          <motion.div
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.2 }}
            className="absolute top-3 right-3 z-[490] w-full max-w-[340px] sm:max-w-[380px] max-h-[calc(100%-24px)] flex flex-col bg-black/95 border border-neutral-800 rounded-xl shadow-2xl backdrop-blur-md overflow-hidden select-none"
          >
            <div className="p-3 border-b border-neutral-800 flex items-center justify-between gap-2 bg-neutral-950">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-white uppercase tracking-wider truncate">
                    Active NWS Alerts ({sortedFilteredWarnings.length})
                  </h3>
                  <p className="text-[10px] text-neutral-400 font-mono truncate">
                    Sorted by severity priority
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {onRetryWarnings && (
                  <button
                    onClick={onRetryWarnings}
                    className="p-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-400 hover:text-white cursor-pointer"
                    title="Refresh NWS alerts now"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${warningsStatus === 'loading' ? 'animate-spin text-blue-400' : ''}`} />
                  </button>
                )}
                <button
                  onClick={() => setShowAlertsDrawer(false)}
                  className="p-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-400 hover:text-white cursor-pointer"
                  title="Close alerts list"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {warningsStatus === 'error' && (
              <div className="px-3 py-2 bg-red-950/60 border-b border-red-800/60 text-[10px] text-red-200 flex items-center justify-between gap-2">
                <span className="truncate">NWS refresh failed{warningsError ? `: ${warningsError}` : ''}</span>
                {onRetryWarnings && (
                  <button onClick={onRetryWarnings} className="underline font-bold shrink-0 cursor-pointer">
                    Retry
                  </button>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-neutral-900 p-1.5 space-y-1">
              {warningsStatus === 'loading' && sortedFilteredWarnings.length === 0 ? (
                <div className="py-8 text-center text-xs text-neutral-400 font-mono">
                  Loading active NWS warnings...
                </div>
              ) : sortedFilteredWarnings.length === 0 ? (
                <div className="py-8 px-4 text-center text-neutral-400">
                  <AlertTriangle className="w-6 h-6 mx-auto mb-2 opacity-30" />
                  <p className="text-xs font-semibold text-neutral-300">No active warnings match current filters</p>
                  <p className="text-[10px] text-neutral-500 mt-1">
                    {warnings.length > 0
                      ? `${warnings.length} active warnings hidden by category filters.`
                      : 'No qualifying NWS warnings are currently active nationwide.'}
                  </p>
                </div>
              ) : (
                sortedFilteredWarnings.map((w) => {
                  const st = WARNING_STYLES[w.category];
                  return (
                    <button
                      key={w.id}
                      onClick={() => handleInspectWarningFromDrawer(w)}
                      className="w-full text-left p-2.5 rounded-lg bg-neutral-950/80 hover:bg-neutral-900 border border-neutral-800/80 hover:border-neutral-700 transition-all cursor-pointer flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border"
                          style={{
                            borderColor: w.color,
                            color: w.color,
                            backgroundColor: 'rgba(0,0,0,0.6)',
                          }}
                        >
                          {w.event}
                        </span>
                        <span className="text-[9px] font-mono text-neutral-400 shrink-0">
                          {w.geometry ? st.shortLabel : 'Zone · No Polygon'}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-200 line-clamp-2 leading-snug">
                        <MapPin className="w-3 h-3 inline mr-1 text-neutral-500" />
                        {w.areaDesc}
                      </p>
                      <div className="flex items-center justify-between text-[9px] text-neutral-500 font-mono">
                        <span className="truncate pr-2">{w.senderName}</span>
                        {w.expires && (
                          <span className="flex items-center gap-1 shrink-0 text-neutral-400">
                            <Clock className="w-2.5 h-2.5" />
                            {new Date(w.expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* HUD Layer with Filtering System and Controls */}
      <div className="absolute top-3 left-3 z-[400] p-2.5 rounded-xl bg-black/95 border border-neutral-800 flex flex-col gap-2 shadow-2xl backdrop-blur-md max-w-[330px] select-none">
        {/* Header, Warnings & NEXRAD Toggles */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-blue-400" />
            <span className="text-xs font-bold text-white uppercase tracking-wider">US MAP (B&W)</span>
          </div>

          <div className="flex items-center gap-1">
            {/* Warnings Toggle */}
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                const nextState = !showWarnings;
                setShowWarnings(nextState);
                if (!nextState) setSelectedWarningId(null);
              }}
              className={`px-2 py-1 rounded-md border text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1 tabular-nums ${alertWidgetStyle}`}
              title={warningsError ? `NWS Error: ${warningsError}` : 'Toggle active weather alert polygons'}
            >
              <AlertTriangle className="w-3 h-3" />
              <span>
                {!showWarnings
                  ? 'ALERTS: OFF'
                  : warningsStatus === 'loading' && warnings.length === 0
                  ? 'ALERTS: ...'
                  : warningsStatus === 'error' && warnings.length === 0
                  ? 'ALERTS: ERR'
                  : `ALERTS: ${filteredWarnings.length}`}
              </span>
            </motion.button>

            {/* Active Alerts Drawer Toggle */}
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                setSelectedWarningId(null);
                setShowAlertsDrawer((v) => !v);
              }}
              className={`p-1 rounded-md border text-[10px] font-bold transition-all cursor-pointer ${
                showAlertsDrawer
                  ? 'bg-white text-black border-white'
                  : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
              }`}
              title="Browse all active NWS warnings nationwide"
            >
              <List className="w-3.5 h-3.5" />
            </motion.button>

            {/* NEXRAD Radar Toggle */}
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => setShowRadar(!showRadar)}
              className={`px-2 py-1 rounded-md border text-[10px] font-bold transition-all cursor-pointer ${
                showRadar
                  ? 'bg-blue-600 border-blue-500 text-white shadow-md'
                  : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              {showRadar ? 'RADAR: ON' : 'RADAR: OFF'}
            </motion.button>
          </div>
        </div>

        {/* Warning Category Filters */}
        {showWarnings && (
          <div className="flex flex-col gap-1 pt-1 border-t border-neutral-800/80">
            <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-400 px-0.5">
              Warning Categories:
            </span>
            <div className="grid grid-cols-3 gap-1">
              {ALL_WARNING_CATEGORIES.map((cat) => {
                const st = WARNING_STYLES[cat];
                const isOn = enabledCategories.has(cat);
                const count = categoryCounts[cat] || 0;
                return (
                  <button
                    key={cat}
                    onClick={() => toggleWarningCategory(cat)}
                    className={`px-1.5 py-1 rounded border text-[9px] font-bold flex items-center justify-between transition-all cursor-pointer tabular-nums ${
                      isOn
                        ? 'bg-neutral-900 border-neutral-700 text-white'
                        : 'bg-neutral-950/60 border-neutral-900 text-neutral-600 hover:text-neutral-400'
                    }`}
                    title={`Toggle ${st.label}`}
                  >
                    <span className="flex items-center gap-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: isOn ? st.color : '#404040' }}
                      />
                      {st.shortLabel}
                    </span>
                    <span className="font-mono text-[9px] opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Camera Category Filter Buttons */}
        <div className="flex flex-col gap-1 pt-1 border-t border-neutral-800/80">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-400">Filter Cameras:</span>
            {showWarnings && filteredWarnings.length > 0 && (
              <button
                onClick={() => setOnlyNearAlerts((v) => !v)}
                className={`px-1.5 py-0.5 rounded border text-[9px] font-bold transition-all cursor-pointer tabular-nums ${
                  onlyNearAlerts
                    ? 'bg-amber-950/80 border-amber-500/80 text-amber-200'
                    : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white'
                }`}
                title="Show only cameras inside or within 25 miles of active warnings"
              >
                Near Alerts ({nearWarningCameraIds.size})
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {/* All */}
            <button
              onClick={() => setFeedType('ALL')}
              className={`px-2 py-1.5 rounded-md border text-[11px] font-bold flex items-center justify-between transition-all cursor-pointer ${
                feedType === 'ALL'
                  ? 'bg-neutral-800 border-neutral-600 text-white shadow-sm'
                  : 'bg-neutral-950/80 border-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-white inline-block" />
                All Feeds
              </span>
              <span className="text-[10px] text-neutral-400">{counts.all}</span>
            </button>

            {/* Traffic */}
            <button
              onClick={() => setFeedType('DATABASE')}
              className={`px-2 py-1.5 rounded-md border text-[11px] font-bold flex items-center justify-between transition-all cursor-pointer ${
                feedType === 'DATABASE'
                  ? 'bg-amber-950/70 border-amber-500/80 text-amber-200 shadow-sm'
                  : 'bg-neutral-950/80 border-neutral-800 text-neutral-400 hover:text-amber-300'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
                Traffic
              </span>
              <span className="text-[10px] text-amber-400/80">{counts.traffic}</span>
            </button>

            {/* Towers */}
            <button
              onClick={() => setFeedType('RADAR_OMEGA')}
              className={`px-2 py-1.5 rounded-md border text-[11px] font-bold flex items-center justify-between transition-all cursor-pointer ${
                feedType === 'RADAR_OMEGA'
                  ? 'bg-emerald-950/70 border-emerald-500/80 text-emerald-200 shadow-sm'
                  : 'bg-neutral-950/80 border-neutral-800 text-neutral-400 hover:text-emerald-300'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                Towers
              </span>
              <span className="text-[10px] text-emerald-400/80">{counts.towers}</span>
            </button>

            {/* Chasers */}
            <button
              onClick={() => setFeedType('WEATHER_WISE')}
              className={`px-2 py-1.5 rounded-md border text-[11px] font-bold flex items-center justify-between transition-all cursor-pointer ${
                feedType === 'WEATHER_WISE'
                  ? 'bg-blue-950/70 border-blue-500/80 text-blue-200 shadow-sm'
                  : 'bg-neutral-950/80 border-neutral-800 text-neutral-400 hover:text-blue-300'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-400 inline-block" />
                Chasers
              </span>
              <span className="text-[10px] text-blue-400/80">{counts.chasers}</span>
            </button>
          </div>
        </div>

        {/* Region Jumps */}
        <div className="flex flex-col gap-1 pt-1 border-t border-neutral-800/80">
          <span className="text-[9px] font-bold uppercase tracking-wider text-neutral-400 px-0.5">Regions:</span>
          <div className="flex flex-wrap gap-1">
            {REGION_PRESETS.map((preset) => {
              const isActive = activeRegion === preset.name;
              return (
                <button
                  key={preset.name}
                  onClick={() => handleRegionClick(preset)}
                  className={`px-2 py-0.5 rounded border text-[10px] transition-all duration-700 cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 border-blue-400 text-white font-bold shadow-[0_0_10px_rgba(59,130,246,0.8)]'
                      : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-800 text-neutral-300 hover:text-white'
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});

CameraMap.displayName = 'CameraMap';
