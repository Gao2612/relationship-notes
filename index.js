import { apply as models } from './services/models.js';
import { apply as reply } from './services/reply.js';
import { apply as timeline } from './services/timeline.js';
import { apply as media } from './services/media.js';
import { apply as profileAnalysis } from './services/profile-analysis.js';
import { apply as importQueue } from './services/import-queue.js';
import { apply as profileBridge } from './services/profile-bridge.js';
import { apply as interpretation } from './services/interpretation.js';
import { apply as affinity } from './services/affinity.js';

const SERVICES = [
  models,
  reply,
  timeline,
  media,
  profileAnalysis,
  importQueue,
  profileBridge,
  interpretation,
  affinity
];

export function apply(ctx) {
  for (const service of SERVICES) service(ctx);
}
