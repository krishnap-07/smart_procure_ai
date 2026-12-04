import axios from 'axios';

const runtimeEnv = (import.meta as ImportMeta & {
  env?: { DEV?: boolean; VITE_API_URL?: string };
}).env;

export const API_BASE_URL =
  runtimeEnv?.VITE_API_URL?.trim() || (runtimeEnv?.DEV ? 'http://127.0.0.1:8000' : '');

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error('API request failed:', error);
    return Promise.reject(error);
  },
);

export default api;
