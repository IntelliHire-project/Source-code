export const ROLE_HOME = {
  candidate: '/candidate/dashboard',
  recruiter: '/recruiter/dashboard',
  admin: '/admin/dashboard',
};

const AUTH_EXCLUDED_PREFIXES = [
  '/signin',
  '/signup',
  '/recruiter/signup',
  '/verify-email',
  '/verify-email-sent',
  '/reset-password',
];

export const roleHomePath = (role) => ROLE_HOME[role] || '/dashboard';

/**
 * Validates that a redirect target is a safe internal app path (prevents open redirects & auth loops).
 * @param {string|null|undefined} rawRedirect
 * @returns {string|null}
 */
export const resolveSafeRedirectPath = (rawRedirect) => {
  if (typeof rawRedirect !== 'string') return null;
  const trimmed = rawRedirect.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return null;
    }
    const pathname = parsed.pathname.toLowerCase();
    if (AUTH_EXCLUDED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
};

/**
 * Resolves the destination path after sign-in, enforcing safe role boundaries.
 * @param {string} role
 * @param {string|null|undefined} rawRedirect
 * @returns {string}
 */
export const resolvePostLoginDestination = (role, rawRedirect) => {
  const safe = resolveSafeRedirectPath(rawRedirect);
  if (!safe) {
    return roleHomePath(role);
  }

  const normalizedRole = String(role || '').toLowerCase();
  if (
    normalizedRole === 'candidate' &&
    (safe.startsWith('/recruiter') || safe.startsWith('/admin') || safe.startsWith('/panel'))
  ) {
    return roleHomePath(role);
  }

  if (
    normalizedRole === 'recruiter' &&
    (safe.startsWith('/candidate') || safe.startsWith('/admin'))
  ) {
    return roleHomePath(role);
  }

  return safe;
};

const buildAuthQueryUrl = (basePath, { redirect = null, email = null, sessionExpired = false } = {}) => {
  const params = new URLSearchParams();
  if (sessionExpired) {
    params.set('session_expired', 'true');
  }
  const safeRedirect = resolveSafeRedirectPath(redirect);
  if (safeRedirect) {
    params.set('redirect', safeRedirect);
  }
  if (typeof email === 'string' && email.trim()) {
    params.set('email', email.trim());
  }
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
};

export const buildSignInUrl = (options = {}) => buildAuthQueryUrl('/signin', options);

export const buildSignUpUrl = (options = {}) => buildAuthQueryUrl('/signup', options);
