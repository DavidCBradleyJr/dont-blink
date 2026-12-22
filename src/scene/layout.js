/**
 * Room layout in metres. The player's pillow is near the origin and the bed points along -Z.
 * Left wall is -X, right wall is +X.
 */
export const ROOM = { x: 2.1, back: 1.0, front: -4.2, height: 2.6 };
export const DOOR = { left: 0.42, right: 1.34, height: 2.08 };
export const CLOSET = { near: -2.05, far: -3.35, height: 2.12, depth: 0.7 };
export const WINDOW = { near: -2.1, far: -3.4, bottom: 0.95, top: 2.25 };
export const BED = { halfWidth: 0.76, head: 0.62, foot: -1.72, top: 0.58 };

/** How far the bedroom door and the closet door swing, in radians, at fully open. */
export const SWING = { door: 1.75, closet: 1.5 };
