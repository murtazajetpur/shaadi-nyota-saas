import { ingestGrowth } from '../server/growth.js';

export default {
  fetch(request) {
    return ingestGrowth(request, process.env);
  },
};
