import axios from 'axios';
import { getToken, clearAuthSession } from '../services/storage';
import { buildSignInUrl } from '../utils/roleRoutes';

const apiInstance = axios.create({
  baseURL: '/api',
});

// Automatically inject JWT authentication headers
apiInstance.interceptors.request.use(
  (config) => {
    const token = getToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor: automatically handles expired or invalid sessions (HTTP 401)
apiInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      // Do not redirect if the 401 is from sign-in or account creation (invalid credentials)
      const requestUrl = error.config?.url || '';
      const isAuthAttempt = requestUrl.includes('/auth/login') || requestUrl.includes('/auth/create-account');

      if (!isAuthAttempt) {
        clearAuthSession();

        if (typeof window !== 'undefined' && window.location.pathname !== '/signin') {
          const currentPath = `${window.location.pathname}${window.location.search || ''}`;
          window.location.href = buildSignInUrl({
            sessionExpired: true,
            redirect: currentPath,
          });
        }
      }
    }
    return Promise.reject(error);
  }
);

export default apiInstance;
