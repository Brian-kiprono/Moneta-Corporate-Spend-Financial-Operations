import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { NavRoute } from '../../config/navigation.ts';
import { hasPermission, type Permission } from '../../config/rbac.ts';
import { createApiClient } from '../../lib/api/client.ts';
import type { Organization, OrganizationMember, Profile, RuntimeMode } from '../../types/domain.ts';

export interface MembershipItem {
  member: OrganizationMember;
  organization: Organization;
}

export interface DemoAccountSummary {
  id: string;
  email: string;
  fullName: string;
  title: string;
  memberships: Array<{ organizationId: string; organizationName: string; role: string }>;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AuthContextValue {
  mode: RuntimeMode;
  demoAccounts: DemoAccountSummary[];
  user: Profile | null;
  memberships: MembershipItem[];
  activeOrg: Organization | null;
  activeMember: OrganizationMember | null;
  loading: boolean;
  activeRoute: NavRoute;
  setActiveRoute: (route: NavRoute) => void;
  can: (perm: Permission) => boolean;
  api: ReturnType<typeof createApiClient>;
  login: (email: string, password: string) => Promise<void>;
  demoLogin: (email: string, preferredOrgId?: string) => Promise<void>;
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    organizationName: string;
    countryCode: string;
    currency: string;
  }) => Promise<void>;
  logout: () => void;
  switchOrganization: (orgId: string) => void;
  refreshSession: () => Promise<void>;
  notify: (type: ToastMessage['type'], message: string) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Security rule: keep session token exclusively in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const orgRef = useRef<string | null>(null);
  tokenRef.current = token;
  orgRef.current = activeOrgId;

  const [mode, setMode] = useState<RuntimeMode>('demo');
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountSummary[]>([]);
  const [user, setUser] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<MembershipItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const api = useMemo(
    () =>
      createApiClient({
        getToken: () => tokenRef.current,
        getOrgId: () => orgRef.current,
      }),
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const fetchSessionWithToken = useCallback(
    async (bearer: string, preferredOrgId?: string) => {
      tokenRef.current = bearer;
      const session = await api.get<{ user: Profile; memberships: MembershipItem[] }>('/auth/session');
      setUser(session.user);
      setMemberships(session.memberships);
      const chosenOrg =
        (preferredOrgId && session.memberships.find((m) => m.organization.id === preferredOrgId)?.organization.id) ||
        session.memberships[0]?.organization.id ||
        null;
      setActiveOrgId(chosenOrg);
      orgRef.current = chosenOrg;
    },
    [api]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const sys = await api.get<{ mode: RuntimeMode; demoAccounts: DemoAccountSummary[] }>('/system/config');
        if (!active) return;
        setMode(sys.mode);
        setDemoAccounts(sys.demoAccounts);
      } catch {
        // ignore initial config error
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [api]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.post<{ token: string }>('/auth/login', { email, password });
      setToken(res.token);
      await fetchSessionWithToken(res.token);
      setActiveRoute('dashboard');
      notify('success', 'Signed in to Moneta.');
    },
    [api, fetchSessionWithToken, notify]
  );

  const demoLogin = useCallback(
    async (email: string, preferredOrgId?: string) => {
      const res = await api.post<{ token: string }>('/auth/demo-login', { email });
      setToken(res.token);
      await fetchSessionWithToken(res.token, preferredOrgId);
      setActiveRoute('dashboard');
      notify('info', `Demo session active as ${email}`);
    },
    [api, fetchSessionWithToken, notify]
  );

  const register = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      organizationName: string;
      countryCode: string;
      currency: string;
    }) => {
      const res = await api.post<{ token: string; organization: Organization }>('/auth/register', payload);
      setToken(res.token);
      await fetchSessionWithToken(res.token, res.organization.id);
      setActiveRoute('dashboard');
      notify('success', `Workspace "${res.organization.name}" created.`);
    },
    [api, fetchSessionWithToken, notify]
  );

  const logout = useCallback(() => {
    setToken(null);
    tokenRef.current = null;
    setUser(null);
    setMemberships([]);
    setActiveOrgId(null);
    orgRef.current = null;
    setActiveRoute('dashboard');
  }, []);

  const switchOrganization = useCallback(
    (orgId: string) => {
      const found = memberships.find((m) => m.organization.id === orgId);
      if (!found) return;
      setActiveOrgId(orgId);
      orgRef.current = orgId;
      setActiveRoute('dashboard');
      notify('info', `Switched tenant workspace to ${found.organization.name} (${found.organization.currency}).`);
    },
    [memberships, notify]
  );

  const refreshSession = useCallback(async () => {
    if (!tokenRef.current) return;
    await fetchSessionWithToken(tokenRef.current, orgRef.current ?? undefined);
  }, [fetchSessionWithToken]);

  const activeMembership = memberships.find((m) => m.organization.id === activeOrgId) ?? memberships[0] ?? null;

  const can = useCallback(
    (perm: Permission) => hasPermission(activeMembership?.member.role, perm),
    [activeMembership]
  );

  return (
    <AuthContext.Provider
      value={{
        mode,
        demoAccounts,
        user,
        memberships,
        activeOrg: activeMembership?.organization ?? null,
        activeMember: activeMembership?.member ?? null,
        loading,
        activeRoute,
        setActiveRoute,
        can,
        api,
        login,
        demoLogin,
        register,
        logout,
        switchOrganization,
        refreshSession,
        notify,
        toasts,
        dismissToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
