import { createFetchHandler } from '../server/index.mjs';

const handler = createFetchHandler({ route: '/api/health' });

export default {
  fetch(request) {
    return handler(request);
  },
};
