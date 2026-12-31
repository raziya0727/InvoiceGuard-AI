import { handle } from './api.js';
import config from './hosting-config.json';

export default {
  fetch(request, env) {
    return handle(request, env.DB, config);
  }
};
