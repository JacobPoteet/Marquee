import { z } from "zod";

// Every widget sits on the 6 by 4 grid in one of four tile shapes, and may
// carry a title. A widget's schema spreads `placement(defaultSize)` into its fields.

export const tileSizes = ["small", "wide", "tall", "large"] as const;
export type TileSize = (typeof tileSizes)[number];

export const placement = (size: TileSize) => ({
  size: z.enum(tileSizes).default(size),
  title: z.string().optional(),
});
