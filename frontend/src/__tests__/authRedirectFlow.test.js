import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import {
  roleHomePath,
  resolveSafeRedirectPath,
  resolvePostLoginDestination,
  buildSignInUrl,
  buildSignUpUrl,
} from '../utils/roleRoutes';
import ProtectedRoute from '../routes/ProtectedRoute';
import SignInPage from '../pages/candidate/SignIn/SignInPage';
import SignupPage from '../pages/candidate/Signup/SignupPage';
import useAuth from '../hooks/useAuth';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('../hooks/useAuth', () => jest.fn());
jest.mock('../components/common/Layout', () => ({ children }) => <div>{children}</div>);
jest.mock('../api/authApi', () => ({
  resendVerification: jest.fn(),
  requestPasswordReset: jest.fn(),
}));

function LocationDisplay() {
  const loc = useLocation();
  return <div data-testid="location-display">{`${loc.pathname}${loc.search}`}</div>;
}

describe('Step 4.1 — Auth Return URL & Redirect Flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    useAuth.mockReturnValue({
      user: null,
      loading: false,
      login: jest.fn(),
      signup: jest.fn(),
    });
  });

  describe('roleRoutes redirect utilities', () => {
    test('resolveSafeRedirectPath accepts valid internal paths and blocks external/loop URLs', () => {
      expect(resolveSafeRedirectPath('/a/A-1001?invite=tok123#q1')).toBe('/a/A-1001?invite=tok123#q1');
      expect(resolveSafeRedirectPath('https://evil.com/a/A-1001')).toBeNull();
      expect(resolveSafeRedirectPath('//evil.com/phish')).toBeNull();
      expect(resolveSafeRedirectPath('/\\evil.com')).toBeNull();
      expect(resolveSafeRedirectPath('/signin?redirect=/a')).toBeNull();
      expect(resolveSafeRedirectPath('/signup')).toBeNull();
      expect(resolveSafeRedirectPath('')).toBeNull();
    });

    test('resolvePostLoginDestination enforces role boundaries', () => {
      expect(resolvePostLoginDestination('candidate', '/a/A-1001?invite=tok')).toBe('/a/A-1001?invite=tok');
      expect(resolvePostLoginDestination('candidate', '/recruiter/assessments')).toBe('/candidate/dashboard');
      expect(resolvePostLoginDestination('recruiter', '/candidate/assessments')).toBe('/recruiter/dashboard');
      expect(resolvePostLoginDestination('recruiter', '/recruiter/assessments')).toBe('/recruiter/assessments');
      expect(roleHomePath('candidate')).toBe('/candidate/dashboard');
    });

    test('buildSignInUrl and buildSignUpUrl build encoded query strings safely', () => {
      expect(
        buildSignInUrl({
          sessionExpired: true,
          redirect: '/a/A-1001?invite=tok',
          email: 'alex@example.com',
        })
      ).toBe('/signin?session_expired=true&redirect=%2Fa%2FA-1001%3Finvite%3Dtok&email=alex%40example.com');

      expect(
        buildSignUpUrl({
          redirect: 'https://evil.com',
          email: 'alex@example.com',
        })
      ).toBe('/signup?email=alex%40example.com');
    });
  });

  describe('ProtectedRoute', () => {
    test('preserves target path and query string in redirect param when unauthenticated', () => {
      render(
        <MemoryRouter initialEntries={['/candidate/assessments/A-1001?invite=tok']}>
          <Routes>
            <Route
              path="/candidate/assessments/:id"
              element={
                <ProtectedRoute allowedRoles={['candidate']}>
                  <div>Protected</div>
                </ProtectedRoute>
              }
            />
            <Route path="/signin" element={<LocationDisplay />} />
          </Routes>
        </MemoryRouter>
      );

      expect(screen.getByTestId('location-display')).toHaveTextContent(
        '/signin?redirect=%2Fcandidate%2Fassessments%2FA-1001%3Finvite%3Dtok'
      );
    });
  });

  describe('SignInPage', () => {
    test('pre-fills email, forwards redirect to signup link, and navigates back to assessment after login', async () => {
      jest.useFakeTimers();
      const loginMock = jest.fn().mockResolvedValueOnce({
        user: { id: 42, email: 'alex@example.com', role: 'candidate' },
      });
      useAuth.mockReturnValue({
        user: null,
        loading: false,
        login: loginMock,
        signup: jest.fn(),
      });

      render(
        <MemoryRouter initialEntries={['/signin?redirect=%2Fa%2FA-1001%3Finvite%3Dtok123&email=alex%40example.com']}>
          <SignInPage />
        </MemoryRouter>
      );

      expect(screen.getByLabelText(/email address/i)).toHaveValue('alex@example.com');
      expect(screen.getByText(/continue to your assessment/i)).toBeInTheDocument();

      const signupLink = screen.getByRole('link', { name: /candidate account/i });
      expect(signupLink).toHaveAttribute(
        'href',
        '/signup?redirect=%2Fa%2FA-1001%3Finvite%3Dtok123&email=alex%40example.com'
      );

      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { value: 'Secret@123' },
      });
      fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

      await waitFor(() => {
        expect(loginMock).toHaveBeenCalledWith('alex@example.com', 'Secret@123', false);
      });

      act(() => {
        jest.advanceTimersByTime(1300);
      });

      expect(mockNavigate).toHaveBeenCalledWith('/a/A-1001?invite=tok123');
    });

    test('falls back to roleHomePath when no redirect param is present', async () => {
      jest.useFakeTimers();
      const loginMock = jest.fn().mockResolvedValueOnce({
        user: { id: 42, email: 'alex@example.com', role: 'candidate' },
      });
      useAuth.mockReturnValue({
        user: null,
        loading: false,
        login: loginMock,
        signup: jest.fn(),
      });

      render(
        <MemoryRouter initialEntries={['/signin']}>
          <SignInPage />
        </MemoryRouter>
      );

      fireEvent.change(screen.getByLabelText(/email address/i), {
        target: { value: 'alex@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { value: 'Secret@123' },
      });
      fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

      await waitFor(() => expect(loginMock).toHaveBeenCalled());
      act(() => {
        jest.advanceTimersByTime(1300);
      });

      expect(mockNavigate).toHaveBeenCalledWith('/candidate/dashboard');
    });
  });

  describe('SignupPage', () => {
    test('pre-fills email and preserves redirect on Log in link and post-signup navigation', async () => {
      jest.useFakeTimers();
      const signupMock = jest.fn().mockResolvedValueOnce({ working: true });
      useAuth.mockReturnValue({
        user: null,
        loading: false,
        login: jest.fn(),
        signup: signupMock,
      });

      render(
        <MemoryRouter initialEntries={['/signup?redirect=%2Fa%2FA-1001%3Finvite%3Dtok123&email=alex%40example.com']}>
          <SignupPage />
        </MemoryRouter>
      );

      expect(screen.getByLabelText(/email address/i)).toHaveValue('alex@example.com');
      expect(screen.getByRole('link', { name: /log in here/i })).toHaveAttribute(
        'href',
        '/signin?redirect=%2Fa%2FA-1001%3Finvite%3Dtok123&email=alex%40example.com'
      );

      fireEvent.change(screen.getByLabelText(/full name/i), {
        target: { value: 'Alex Rivera' },
      });
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { value: 'Secret@123' },
      });
      fireEvent.change(screen.getByLabelText(/^confirm password$/i), {
        target: { value: 'Secret@123' },
      });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      await waitFor(() => expect(signupMock).toHaveBeenCalled());
      act(() => {
        jest.advanceTimersByTime(1600);
      });

      expect(mockNavigate).toHaveBeenCalledWith(
        '/signin?redirect=%2Fa%2FA-1001%3Finvite%3Dtok123',
        expect.objectContaining({
          state: expect.objectContaining({
            email: 'alex@example.com',
            redirect: '/a/A-1001?invite=tok123',
          }),
        })
      );
    });
  });
});
