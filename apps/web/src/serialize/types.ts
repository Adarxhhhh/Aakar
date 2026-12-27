/** What the check engines are given about a board (PROMPT.md sections 8.1 and 11.1). */
import type { Notes } from '../files/notes.ts';
import type { Level } from '../interview/frameworks.ts';
import type { ProblemBrief } from '../interview/problems.ts';

export interface GraphNode {
  /** `n1`, `n2` and so on, in reading order. */
  id: string;
  /** A component kind, or `generic_box`. */
  kind: string;
  kindSource: 'palette' | 'inferred' | 'unknown';
  label: string;
  tech?: string;
  replicas?: number;
  shards?: number;
  role?: string;
  consistency?: string;
  ttl?: string;
  partitionKey?: string;
  capacity?: string;
  notes?: string;
  stepId?: string;
  zoneId?: string;
  /** A coarse grid cell. */
  pos?: { col: number; row: number };
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  bidirectional: boolean;
  label?: string;
  protocol?: string;
  mode: 'sync' | 'async';
  qps?: string;
  payload?: string;
  seq?: number;
  stepId?: string;
  /** `snapped` means an end was not bound, and was close enough to be taken as joined. */
  bindingSource: 'bound' | 'snapped';
}

export interface GraphZone {
  id: string;
  kind: string;
  name: string;
  members: string[];
}

export interface GraphAnnotation {
  id: string;
  text: string;
  attachedTo?: string;
  /** The smallest frame it stands in. */
  zoneId?: string;
  stepId?: string;
}

export interface SceneGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  zones: GraphZone[];
  annotations: GraphAnnotation[];
  flowSummary: string;
  stats: { nodeCount: number; edgeCount: number; unknownKindCount: number };
}

export interface LintFinding {
  id: string;
  severity: 'error' | 'warn' | 'info';
  message: string;
  targets: string[];
  stepId?: string;
}

/** Keyed by step id. */
export type Rubric = Record<
  string,
  {
    title: string;
    goal: string;
    pitfalls: string[];
    expectation: string;
    criteria: {
      id: string;
      label: string;
      weight: number;
      anchors: { '0': string; '2': string; '4': string };
    }[];
  }
>;

/** Filled in when a board is submitted again (section 9.6). */
export interface PreviousReviewDigest {
  stepScores: Record<string, number>;
  /** `id` is the one the earlier review's suggestion is known by, for `resolves` to name. */
  suggestions: { id: string; title: string; addressed: boolean }[];
  changes: string[];
}

export interface ReviewImage {
  id: string;
  label: string;
  stepIds: string[];
  mime: 'image/png';
  base64: string;
  width: number;
  height: number;
}

export interface ReviewInput {
  schemaVersion: 1;
  problem: { title: string; summary: string; brief?: ProblemBrief };
  level: Level;
  framework: {
    id: string;
    steps: { id: string; title: string; timeShare: number; optional?: boolean }[];
  };
  timing: { totalSec: number; perStepSec: Record<string, number> };
  notes: Notes;
  graph: SceneGraph;
  lints: LintFinding[];
  images: ReviewImage[];
  rubric: Rubric;
  meta?: { compaction?: string[] };
  previousReview?: PreviousReviewDigest;
}
