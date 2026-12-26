import type { MediaTool } from '../media-tool-names';

export type PlannedCommand = { tool: MediaTool; args: string[] };

export type RenditionPlanner = typeof import('../rendition-planner').renditionPlanner;
