import { createFetchHandler } from '../server/index.mjs';

const handler = createFetchHandler({ route: '/api/chat' });

export default {
  fetch(request) {
    return handler(request);
  },
};
