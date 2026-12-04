import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { authService } from '@/services/api/auth.service';
import { showSuccessNotification, showErrorNotification } from '@/utils/error-handler';
import { useAuth } from '@/contexts';
import { generateAvatarUrl } from '@/utils/avatarHelpers';
import type { LoginCredentials, ChangePasswordData } from '@/types/api/auth.types';
import type { ApiResponse } from '@/services/api/client';
import { QueryKeys } from '@/lib/queryKeys';

export const useLogin = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { login } = useAuth();

  return useMutation({
    mutationFn: (credentials: LoginCredentials) => authService.login(credentials),
    meta: { skipGlobalError: true },
    onSuccess: (response) => {
      const data = response.data!;

      // Clear stale query cache from previous sessions before starting new one
      queryClient.clear();
      sessionStorage.removeItem('payroll-query-cache');

      // Session cookie is set by the server; register the profile in AuthContext
      login({
        id: String(data.user.id),
        email: data.user.email,
        name: data.user.fullname,
        username: data.user.username,
        role: data.user.role,
        avatar: generateAvatarUrl()
      });

      // Navigate based on role
      if (data.user.role === 'admin' || data.user.role === 'quanly' || data.user.role === 'ketoan' || data.user.role === 'giamdoc') {

        navigate('/dashboard');
      } else if (data.user.role === 'nhanvien') {

        navigate('/employee');
      } else {

        navigate('/');
      }
    },
    // Error handling is now done globally in React Query - will display response.message from backend
  });
};

export const useGoogleLogin = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { login } = useAuth();

  return useMutation({
    mutationFn: (idToken: string) => authService.loginWithGoogle(idToken),
    meta: { skipGlobalError: true },
    onSuccess: (response) => {
      const data = response.data!;

      // Clear stale query cache from previous sessions before starting new one
      queryClient.clear();
      sessionStorage.removeItem('payroll-query-cache');

      // Session cookie is set by the server; register the profile in AuthContext
      login({
        id: String(data.user.id),
        email: data.user.email,
        name: data.user.fullname,
        username: data.user.username,
        role: data.user.role,
        avatar: generateAvatarUrl()
      });

      // Navigate based on role
      if (data.user.role === 'admin' || data.user.role === 'quanly' || data.user.role === 'ketoan' || data.user.role === 'giamdoc') {
        navigate('/dashboard');
      } else if (data.user.role === 'nhanvien') {
        navigate('/employee');
      } else {
        navigate('/');
      }
    },
  });
};

/**
 * Logout mutation. Pass { skipApiCall: true } when the backend has already
 * invalidated the session token (the /auth/change-password flow blacklists
 * the current token on success) — calling POST /auth/logout then can only
 * ever return 401 and pollute API error metrics without any effect.
 */
export const useLogout = (options?: { skipApiCall?: boolean }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { logout } = useAuth();

  return useMutation({
    mutationFn: (): Promise<ApiResponse<void>> => {
      if (options?.skipApiCall) {
        authService.clearLocalSession();
        return Promise.resolve({} as ApiResponse<void>);
      }
      return authService.logout();
    },
    onSuccess: (response) => {
      // Clear all cached data
      queryClient.clear();

      // Clear AuthContext
      logout();

      if (response.message) {
        showSuccessNotification(response.message);
      }

      navigate('/login');
    },
    onError: (error: unknown) => {
      // Even if logout fails, clear local data and redirect
      queryClient.clear();
      logout();
      navigate('/login');
      // Don't show error notification for logout failures
    },
  });
};

export const useCurrentUser = () => {
  return useQuery({
    queryKey: QueryKeys.auth.currentUser,
    queryFn: () => authService.getCurrentUser(),
    enabled: authService.isAuthenticated(),
    gcTime: 10 * 60 * 1000, // 10 minutes
  });
};

/**
 * /auth/me for the forced password-change gate. Always fresh (staleTime 0,
 * refetch on mount) so a just-flagged employee sees the gate immediately.
 * Callers idle the query by passing enabled=false once /auth/me has answered
 * "no change needed" this session: every employee /auth/me runs an argon2id
 * compare (~64MB alloc, tens of ms CPU), so refetching on every window focus
 * would tax the auth path forever.
 */
export const useCurrentUserForPasswordGate = (enabled: boolean) => {
  return useQuery({
    queryKey: QueryKeys.auth.currentUser,
    queryFn: () => authService.getCurrentUser(),
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
};

export const useChangePassword = () => {

  return useMutation({
    mutationFn: (data: ChangePasswordData) => authService.changePassword(data),
    onSuccess: (response) => {
      if (response.message) {
        showSuccessNotification(response.message);
      }
    },
    // Error handling is now done globally in React Query - will display response.message from backend
  });
};

// Check if user is authenticated
export const useIsAuthenticated = () => {
  return authService.isAuthenticated();
};

// Get user role
export const useUserRole = () => {
  return authService.getUserRole();
};

// Check if user has specific role
export const useHasRole = (role: 'admin' | 'quanly') => {
  return authService.hasRole(role);
};

// Check if user has unknown of the roles
export const useHasAnyRole = (roles: ('admin' | 'quanly')[]) => {
  return authService.hasAnyRole(roles);
};
