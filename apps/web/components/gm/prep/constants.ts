/** The parts of a scene or a place: the declared fields, the texts, the links, the lines, the Tests. */
export const SCENE_SECTIONS = ["fields", "text", "links", "lines", "tests"] as const;
export type SceneSection = (typeof SCENE_SECTIONS)[number];
