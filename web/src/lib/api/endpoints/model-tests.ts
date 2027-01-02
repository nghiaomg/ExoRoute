import type { ModelTestResponse, ModelTestTarget } from '../../types';
import { request } from '../core';

export const modelTestApi = {
  testModels: (models: ModelTestTarget[], signal?: AbortSignal) =>
    request<ModelTestResponse>('/models/test', {
      method: 'POST',
      body: JSON.stringify({ models }),
      ...(signal ? { signal } : {}),
    }),
};
