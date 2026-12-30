// The layers of the AREA tab: the place the party is at, the scene being played, and the tracker (`?tab=track` opens it).
export const SCENE_LAYERS = ["area", "scene", "fight"] as const;
export type SceneLayer = (typeof SCENE_LAYERS)[number];
