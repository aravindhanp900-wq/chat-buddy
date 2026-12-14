import { createFetchHandler } from '../server/index.mjs';

const handler = createFetchHandler({ route: '/api/live-token' });

export default {
  fetch(request) {
    return handler(request);
  },
};
