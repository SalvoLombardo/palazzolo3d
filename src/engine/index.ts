/**
 * API pubblica del motore 3D: l'unico punto da cui il resto dell'applicazione
 * può importare il motore (la regola è verificata dal lint).
 *
 * Si esporta solo ciò che serve a chi usa il motore; tutto il resto (gruppo dei
 * sottosistemi, render loop, renderer, adattatori del browser) resta un dettaglio
 * interno, libero di cambiare senza toccare `app/`.
 */
export {
  Engine,
  type EngineContext,
  type EngineEvents,
  type EngineOptions,
  type EnginePlatform,
  type SubsystemFactory,
} from './core/Engine.ts';
export { EventBus, type Listener } from './core/EventBus.ts';
export type { FrameScheduler, VisibilitySource } from './core/RenderLoop.ts';
export type { Subsystem } from './core/Subsystem.ts';
export { QUALITY_TIERS, type QualityTier } from './rendering/QualityTier.ts';
export type { RenderStats } from './rendering/RendererSubsystem.ts';
export type { AssetHandle, AssetLoader, AssetManager } from './assets/AssetManager.ts';
export { instantiateModel, type ModelAsset } from './assets/gltf.ts';
export { loadDebugPanel } from './debug/loadDebugPanel.ts';
export type { DebugPanel } from './debug/DebugPanel.ts';
export type { Viewport } from './rendering/viewport.ts';
export type { CameraSetup, CameraView, OrbitConstraints, Vec3Tuple } from './camera/cameraView.ts';
export { GROUND_CLEARANCE_M, type GoToOptions } from './camera/CameraControlsSubsystem.ts';
export type { CameraAction } from './input/actions.ts';
export { cameraActionForKey, type KeyInput } from './input/keyboard.ts';
export {
  TEST_SCENE_BOOKMARKS,
  TEST_SCENE_CAMERA,
  TEST_SCENE_MONUMENTS,
  testScene,
  type TestSceneOptions,
} from './world/testScene.ts';
export { environment, type EnvironmentSettings } from './world/environment.ts';
export type { GroundHeight, SurfaceGeometry } from './world/groundHeight.ts';
export {
  zoneManager,
  type WorldZone,
  type ZoneEvent,
  type ZoneLayerKind,
  type ZoneLayerSource,
  type ZoneManagerOptions,
} from './world/ZoneManager.ts';
export { describeMonuments, type WorldMonument } from './world/monumentLayer.ts';
export type { WorldPoi } from './poi/poiLayer.ts';
export type { PoiDescription } from './poi/PoiMarkers.ts';
export type { BellTowerParams, ChurchBaroqueParams } from './procedural/churchBaroque.ts';
export type { PlaceholderParams } from './procedural/placeholder.ts';
export {
  distanceToBox,
  type Point3,
  type StreamingRadii,
  type ZoneBounds,
} from './world/zoneStreaming.ts';
export {
  azimuthToDirection,
  azimuthToYaw,
  modelYaw,
  sceneToUtm,
  utmToScene,
  type SceneOrigin,
  type UtmPoint,
  type Vector3Tuple,
} from './geo/coordinates.ts';
