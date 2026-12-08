// Other copies start in offline mode. The local AI server supplies its own config.
export const WORKER_URL = globalThis.location?.origin === 'https://sejin123.github.io'
  ? 'https://meme-lab-ai.meme-lab-ai-worker.workers.dev'
  : '';
