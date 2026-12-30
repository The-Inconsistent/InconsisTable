// The layers of the AREA tab: what is happening where the party is, and the tracker (`?tab=track` opens it).
export const SCENE_LAYERS = ["area", "fight"] as const;
export type SceneLayer = (typeof SCENE_LAYERS)[number];
