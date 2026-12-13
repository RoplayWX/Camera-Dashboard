import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { CameraData, ViewMode, CapturedSnapshot, getCameraRole } from './types/camera';
import { WeatherWarning } from './types/weatherWarning';
import {
  fetchCameras,
  CURATED_FEATURED_CAMERAS,
  getFavoriteIds,
  toggleFavorite,
  isCentralFloridaCamera,
} from './services/cameraService';
import { fetchActiveWarningsResult } from './services/weatherWarningService';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { FocusView } from './components/FocusView';
import { MultiViewMatrix } from './components/MultiViewMatrix';
import { CameraMap } from './components/CameraMap';
import { SnapshotGalleryModal } from './components/SnapshotGalleryModal';
import { SystemLoadingScreen } from './components/SystemLoadingScreen';
import { motion, AnimatePresence } from 'motion/react';
import { Radio } from 'lucide-react';

const WALL_SLOTS_STORAGE_KEY = 'camera_dashboard_wall_slots_v1';

export default function App() {
  const [cameras, setCameras] = useState<CameraData[]>(CURATED_FEATURED_CAMERAS);
  const [selectedCamera, setSelectedCamera] = useState<CameraData>(() => {
    const randomIndex = Math.floor(Math.random() * CURATED_FEATURED_CAMERAS.length);
    return CURATED_FEATURED_CAMERAS[randomIndex] || CURATED_FEATURED_CAMERAS[0];
  });
  const [gridCameras, setGridCameras] = useState<(CameraData | null)[]>(CURATED_FEATURED_CAMERAS.slice(0, 9));
  const [viewMode, setViewMode] = useState<ViewMode>('focus');
  const hasInitializedGridRef = useRef<boolean>(false);
  const hasUserSelectedCameraRef = useRef<boolean>(false);

  // Loading state
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [loadedCount, setLoadedCount] = useState<number>(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState<boolean>(true);

  // Auto-patrol
  const [autoPatrol, setAutoPatrol] = useState<boolean>(false);
  const [patrolCountdown, setPatrolCountdown] = useState<number>(15);

  // Favorites & Snapshots
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => getFavoriteIds());
  const [snapshots, setSnapshots] = useState<CapturedSnapshot[]>([]);
  const [isGalleryOpen, setIsGalleryOpen] = useState<boolean>(false);

  // Responsive UI & State Filter
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [selectedState, setSelectedState] = useState<string>('');
  const [promotedCameraId, setPromotedCameraId] = useState<string | null>(null);
  const [filteredPool, setFilteredPool] = useState<CameraData[]>([]);

  // Shared NWS Weather Warnings (single source of truth for Map & Sidebar)
  const [warnings, setWarnings] = useState<WeatherWarning[]>([]);
  const [warningsStatus, setWarningsStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [warningsError, setWarningsError] = useState<string | null>(null);

  const loadWarnings = useCallback(async () => {
    const res = await fetchActiveWarningsResult();
    if (res.status === 'ok' || res.status === 'not_modified') {
      if (res.warnings !== null) {
        setWarnings(res.warnings);
      }
      setWarningsStatus('ok');
      setWarningsError(null);
    } else {
      // Preserve last known warnings on transient error
      if (res.warnings !== null) {
        setWarnings(res.warnings);
      }
      setWarningsStatus('error');
      setWarningsError(res.errorMessage || 'NWS feed unavailable');
    }
  }, []);

  useEffect(() => {
    loadWarnings();
    const interval = setInterval(loadWarnings, 60000);
    return () => clearInterval(interval);
  }, [loadWarnings]);

  // Reconcile updated live camera/chaser dataset without interrupting running video playback
  const reconcileCameraDataset = useCallback((data: CameraData[]) => {
    setCameras(data);
    setLoadedCount(data.length);
    if (data.length === 0) return;

    const byId = new Map<string, CameraData>();
    const byUrl = new Map<string, CameraData>();
    for (const c of data) {
      byId.set(c.id, c);
      byUrl.set(c.streamUrl, c);
    }

    setSelectedCamera((curr) => {
      const updated = byId.get(curr.id) || byUrl.get(curr.streamUrl);
      if (!updated) return curr;
      // Avoid unnecessary state churn if unchanged
      if (
        curr.location === updated.location &&
        curr.cleanName === updated.cleanName &&
        curr.coordinates[0] === updated.coordinates[0] &&
        curr.coordinates[1] === updated.coordinates[1]
      ) {
        return curr;
      }
      return updated;
    });

    setGridCameras((prev) => {
      let changed = false;
      const next = prev.map((slot) => {
        if (!slot) return null;
        const updated = byId.get(slot.id) || byUrl.get(slot.streamUrl);
        if (!updated) return slot;
        if (
          slot.location !== updated.location ||
          slot.cleanName !== updated.cleanName ||
          slot.coordinates[0] !== updated.coordinates[0] ||
          slot.coordinates[1] !== updated.coordinates[1]
        ) {
          changed = true;
          return updated;
        }
        return slot;
      });
      return changed ? next : prev;
    });
  }, []);

  // Fetch full camera dataset on mount and randomize landing camera / restore saved wall slots
  useEffect(() => {
    let isMounted = true;
    fetchCameras({
      onProgress: (count) => {
        if (isMounted) setLoadedCount(count);
      },
      onProgressiveUpdate: (fullData) => {
        if (isMounted) {
          reconcileCameraDataset(fullData);
        }
      },
    })
      .then((data) => {
        if (!isMounted) return;
        setCameras(data);
        setIsInitializing(false);

        if (data.length > 0) {
          if (!hasUserSelectedCameraRef.current) {
            // Prefer a live Chaser, Central FL feed, or Tower on initial launch
            const priorityPool = data.filter(
              (c) => getCameraRole(c) === 'CHASER' || isCentralFloridaCamera(c) || getCameraRole(c) === 'TOWER'
            );
            const pickFrom = priorityPool.length > 0 ? priorityPool : data;
            const randomIndex = Math.floor(Math.random() * pickFrom.length);
            setSelectedCamera(pickFrom[randomIndex]);
          }

          // Restore saved Surveillance Wall slots from localStorage if present
          let restoredGrid: (CameraData | null)[] | null = null;
          try {
            const raw = localStorage.getItem(WALL_SLOTS_STORAGE_KEY);
            if (raw !== null) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                const camById = new Map(data.map((c) => [c.id, c]));
                restoredGrid = Array.from({ length: 9 }).map((_, idx) => {
                  const id = parsed[idx];
                  return typeof id === 'string' ? camById.get(id) ?? null : null;
                });
              }
            }
          } catch {
            // ignore storage parse failures
          }

          if (restoredGrid) {
            setGridCameras(restoredGrid);
          } else {
            const initialGrid = [
              ...data.filter((c) => getCameraRole(c) === 'CHASER').slice(0, 3),
              ...data.filter((c) => isCentralFloridaCamera(c) && getCameraRole(c) === 'TOWER').slice(0, 2),
              ...data.filter((c) => isCentralFloridaCamera(c) && getCameraRole(c) === 'TRAFFIC').slice(0, 4),
              ...data.filter((c) => getCameraRole(c) === 'TOWER').slice(0, 4),
            ].slice(0, 9);
            setGridCameras(initialGrid);
          }
          hasInitializedGridRef.current = true;
        }
      })
      .catch((err) => {
        console.error('Initial cameras fetch error', err);
        setIsInitializing(false);
      });

    return () => {
      isMounted = false;
    };
  }, [reconcileCameraDataset]);

  // Seamless 60-second background sync for live chasers & FL511 cameras
  useEffect(() => {
    let isMounted = true;
    const syncCameras = () => {
      if (document.visibilityState === 'hidden') return;
      fetchCameras({
        force: true,
        onProgressiveUpdate: (fullData) => {
          if (isMounted) reconcileCameraDataset(fullData);
        },
      })
        .then((data) => {
          if (isMounted) reconcileCameraDataset(data);
        })
        .catch(() => {});
    };

    const interval = setInterval(syncCameras, 60000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncCameras();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reconcileCameraDataset]);

  // Persist Surveillance Wall slots whenever modified after dataset initialization
  useEffect(() => {
    if (!hasInitializedGridRef.current) return;
    try {
      const slotIds = Array.from({ length: 9 }).map((_, idx) => gridCameras[idx]?.id ?? null);
      localStorage.setItem(WALL_SLOTS_STORAGE_KEY, JSON.stringify(slotIds));
    } catch {
      // ignore storage quota errors
    }
  }, [gridCameras]);

  // Smart Auto-Patrol / Navigation pool: follows active sidebar filters when non-empty
  const activeCameraPool = useMemo(() => {
    return filteredPool.length > 0 ? filteredPool : cameras;
  }, [filteredPool, cameras]);

  // Auto-Patrol interval
  useEffect(() => {
    if (!autoPatrol || activeCameraPool.length === 0) return;

    const timer = setInterval(() => {
      setPatrolCountdown((prev) => {
        if (prev <= 1) {
          setSelectedCamera((curr) => {
            const currIdx = activeCameraPool.findIndex((c) => c.id === curr.id);
            const nextIdx = currIdx === -1 ? 0 : (currIdx + 1) % activeCameraPool.length;
            return activeCameraPool[nextIdx];
          });
          return 15;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [autoPatrol, activeCameraPool]);

  // Camera navigation
  const handleNextCamera = useCallback(() => {
    if (activeCameraPool.length === 0) return;
    hasUserSelectedCameraRef.current = true;
    const currIdx = activeCameraPool.findIndex((c) => c.id === selectedCamera.id);
    const nextIdx = currIdx === -1 ? 0 : (currIdx + 1) % activeCameraPool.length;
    setSelectedCamera(activeCameraPool[nextIdx]);
  }, [activeCameraPool, selectedCamera]);

  const handlePrevCamera = useCallback(() => {
    if (activeCameraPool.length === 0) return;
    hasUserSelectedCameraRef.current = true;
    const currIdx = activeCameraPool.findIndex((c) => c.id === selectedCamera.id);
    const prevIdx = currIdx <= 0 ? activeCameraPool.length - 1 : currIdx - 1;
    setSelectedCamera(activeCameraPool[prevIdx]);
  }, [activeCameraPool, selectedCamera]);

  const handleRandomFeed = useCallback(() => {
    if (activeCameraPool.length === 0) return;
    hasUserSelectedCameraRef.current = true;
    const randomIndex = Math.floor(Math.random() * activeCameraPool.length);
    setSelectedCamera(activeCameraPool[randomIndex]);
  }, [activeCameraPool]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable)) {
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextCamera();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevCamera();
      } else if (e.key === '1') {
        setViewMode('focus');
      } else if (e.key === '2') {
        setViewMode('grid-2x2');
      } else if (e.key === '3') {
        setViewMode('grid-3x3');
      } else if (e.key === '4') {
        setViewMode('map');
      } else if (e.key.toLowerCase() === 'p' || e.code === 'Space') {
        e.preventDefault();
        setAutoPatrol((v) => !v);
        setPatrolCountdown(15);
      } else if (e.key.toLowerCase() === 'r') {
        handleRandomFeed();
      } else if (e.key.toLowerCase() === 's' && viewMode === 'focus') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('camera-dashboard:capture-snapshot'));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleNextCamera, handlePrevCamera, handleRandomFeed, viewMode]);

  const handleToggleFav = useCallback((id: string) => {
    toggleFavorite(id);
    setFavoriteIds(new Set(getFavoriteIds()));
  }, []);

  const handleAddToGrid = useCallback((cam: CameraData) => {
    setGridCameras((prev) => {
      const exists = prev.find((c) => c?.id === cam.id);
      if (exists) return prev;
      // If there's an empty slot, fill the first empty slot
      const emptyIdx = prev.findIndex((c) => c === null);
      if (emptyIdx !== -1) {
        const updated = [...prev];
        updated[emptyIdx] = cam;
        return updated;
      }
      return [cam, ...prev.slice(0, 8)];
    });
    setViewMode((curr) => (curr === 'grid-2x2' || curr === 'grid-3x3' ? curr : 'grid-2x2'));
  }, []);

  const handleLoadCamerasToWall = useCallback((cams: CameraData[], targetLayout: 'grid-2x2' | 'grid-3x3') => {
    const maxSlots = targetLayout === 'grid-2x2' ? 4 : 9;
    const nextSlots: (CameraData | null)[] = Array.from({ length: 9 }).map((_, idx) =>
      idx < maxSlots ? cams[idx] ?? null : null
    );
    setGridCameras(nextSlots);
    setViewMode(targetLayout);
  }, []);

  const handleUpdateGridSlot = useCallback((index: number, cam: CameraData | null) => {
    setGridCameras((prev) => {
      const updated = [...prev];
      while (updated.length <= index) {
        updated.push(null);
      }
      updated[index] = cam;
      return updated;
    });
  }, []);

  const handleSnapshotCaptured = useCallback((snap: CapturedSnapshot) => {
    setSnapshots((prev) => [snap, ...prev]);
  }, []);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#000000] text-white antialiased font-sans">
      {/* Top Header */}
      <Header
        viewMode={viewMode}
        onSetViewMode={setViewMode}
        cameraCount={cameras.length}
        autoPatrol={autoPatrol}
        onToggleAutoPatrol={() => {
          setAutoPatrol((v) => !v);
          setPatrolCountdown(15);
        }}
        patrolCountdown={patrolCountdown}
        snapshotCount={snapshots.length}
        onOpenSnapshots={() => setIsGalleryOpen(true)}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((v) => !v)}
        onRandomizeCamera={handleRandomFeed}
      />

      {/* Main App Workspace */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Sidebar */}
        <div
          className={`h-full transition-all duration-300 ease-in-out shrink-0 ${
            isSidebarOpen
              ? 'w-full sm:w-80 md:w-96 fixed sm:static inset-y-14 left-0 z-40'
              : 'w-16 hidden sm:block'
          }`}
        >
          <Sidebar
            cameras={cameras}
            selectedCamera={selectedCamera}
            selectedState={selectedState}
            onSelectState={setSelectedState}
            onSelectCamera={(cam) => {
              hasUserSelectedCameraRef.current = true;
              setSelectedCamera(cam);
              setViewMode('focus');
              if (window.innerWidth < 1024) {
                setIsSidebarOpen(false);
              }
            }}
            onAddToGrid={handleAddToGrid}
            onToggleFavorite={handleToggleFav}
            favoriteIds={favoriteIds}
            onRandomFeed={handleRandomFeed}
            isOpen={isSidebarOpen}
            onClose={() => setIsSidebarOpen((v) => !v)}
            promotedCameraId={promotedCameraId}
            onPromoteCamera={setPromotedCameraId}
            warnings={warnings}
            onFilteredCamerasChange={setFilteredPool}
            onGoBack={
              selectedState || promotedCameraId
                ? () => {
                    if (promotedCameraId) setPromotedCameraId(null);
                    if (selectedState) setSelectedState('');
                  }
                : undefined
            }
            className="w-full h-full"
          />
        </div>

        {/* Center Viewport with Animated Presence */}
        <main className="flex-1 h-full min-w-0 overflow-hidden relative flex flex-col bg-[#000000]">
          <AnimatePresence mode="wait">
            {viewMode === 'focus' && (
              <motion.div
                key="view-focus"
                initial={{ opacity: 0, scale: 0.99 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                transition={{ duration: 0.18 }}
                className="w-full h-full"
              >
                <FocusView
                  camera={selectedCamera}
                  onNextCamera={handleNextCamera}
                  onPrevCamera={handlePrevCamera}
                  onAddToGrid={handleAddToGrid}
                  onToggleFavorite={handleToggleFav}
                  isFavorite={favoriteIds.has(selectedCamera.id)}
                  onSnapshot={handleSnapshotCaptured}
                  onJumpToMap={() => setViewMode('map')}
                  onSelectCamera={setSelectedCamera}
                />
              </motion.div>
            )}

            {(viewMode === 'grid-2x2' || viewMode === 'grid-3x3') && (
              <motion.div
                key={`view-${viewMode}`}
                initial={{ opacity: 0, scale: 0.99 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                transition={{ duration: 0.18 }}
                className="w-full h-full"
              >
                <MultiViewMatrix
                  layout={viewMode}
                  activeCameras={gridCameras}
                  allCameras={cameras}
                  onSelectFocus={(cam) => {
                    setSelectedCamera(cam);
                    setViewMode('focus');
                  }}
                  onUpdateSlot={handleUpdateGridSlot}
                  onSnapshot={handleSnapshotCaptured}
                />
              </motion.div>
            )}

            {viewMode === 'map' && (
              <motion.div
                key="view-map"
                initial={{ opacity: 0, scale: 0.99 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                transition={{ duration: 0.18 }}
                className="w-full h-full"
              >
                <CameraMap
                  cameras={cameras}
                  selectedCamera={selectedCamera}
                  selectedState={selectedState}
                  warnings={warnings}
                  warningsStatus={warningsStatus}
                  warningsError={warningsError}
                  onRetryWarnings={loadWarnings}
                  onSelectCamera={(cam) => {
                    setPromotedCameraId(cam.id);
                    setSelectedCamera(cam);
                    setViewMode('focus');
                  }}
                  onAddToGrid={handleAddToGrid}
                  onLoadCamerasToWall={handleLoadCamerasToWall}
                  className="w-full h-full"
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Syncing dataset banner with motion */}
          <AnimatePresence>
            {isInitializing && (
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 15 }}
                className="absolute bottom-3 right-3 z-30 px-3 py-1.5 rounded-lg bg-neutral-950/95 border border-neutral-800 shadow-2xl backdrop-blur-md flex items-center gap-2 text-[11px] text-neutral-300 font-medium"
              >
                <Radio className="w-3.5 h-3.5 text-blue-400 animate-spin" />
                <span>Syncing live chasers & FL511 nodes ({loadedCount.toLocaleString()})...</span>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Snapshot Gallery Modal */}
      <SnapshotGalleryModal
        snapshots={snapshots}
        isOpen={isGalleryOpen}
        onClose={() => setIsGalleryOpen(false)}
        onClear={() => setSnapshots([])}
        onDeleteOne={(id) => setSnapshots((prev) => prev.filter((s) => s.id !== id))}
      />

      {/* High-Tech System Loading / Assets Initializing Screen */}
      {showLoadingScreen && (
        <SystemLoadingScreen
          loadedCount={loadedCount}
          isReady={!isInitializing}
          onComplete={() => setShowLoadingScreen(false)}
        />
      )}
    </div>
  );
}
