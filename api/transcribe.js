import { createFetchHandler } from '../server/index.mjs';

const handler = createFetchHandler({ route: '/api/transcribe' });

export default {
  fetch(request) {
    return handler(request);
  },
};
