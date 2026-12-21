"use client";

import { useCallback, useEffect, useState } from "react";

import { AdsWorkspace } from "../ads/AdsWorkspace";
import { AdultWorkspace } from "../adult/AdultWorkspace";
import { AudioWorkspace } from "../audio/AudioWorkspace";
import { MoviesWorkspace } from "../movies/MoviesWorkspace";
import { RoomsAndCommunityWorkspace } from "../rooms/RoomsAndCommunityWorkspace";
import { StreamingWorkspace } from "../streaming/StreamingWorkspace";
import { OverviewWorkspace } from "../overview/OverviewWorkspace";
import { RbacAndSecurityWorkspace } from "../rbac/RbacAndSecurityWorkspace";
import { StudioWorkspace } from "../studio/StudioWorkspace";
import { getAdminAuthStatus, getUsersSummary, logoutAdmin } from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthState,
  type AdminWorkspaceId,
  type AdsSubTab,
  type AdultSubTab,
  type MoviesSubTab,
  type OverviewSubTab,
  type RoomsSubTab,
  type StreamingSubTab,
  type StudioSubTab,
  type SystemSubTab,
  type UsersSubTab,
  type UsersSummaryStats,
} from "../shared/admin-types";
import { AdminAuthGate } from "../shared/AdminAuthGate";
import { UsersWorkspace } from "../users/UsersWorkspace";
import { ADMIN_WORKSPACES, AdminWorkspaceShell } from "./AdminWorkspaceShell";

function canViewWorkspace(user: AdminAuthState["user"], id: AdminWorkspaceId): boolean {
  if (id === "audio") {
    return hasAdminPerm(user, "movies", "view") || hasAdminPerm(user, "system", "view");
  }
  if (id === "studio") {
    return hasAdminPerm(user, "studio", "view") || hasAdminPerm(user, "streaming", "view");
  }
  return hasAdminPerm(user, id, "view");
}

const INITIAL_AUTH: AdminAuthState = {
  loaded: false,
  authenticated: false,
  user: null,
  needsSetup: false,
  tokenConfigured: false,
  hasStaffAccounts: true,
  writable: false,
  adminSlug: "admin",
};

const DEFAULT_SUB_TABS: Record<AdminWorkspaceId, string> = {
  overview: "overview",
  studio: "hero",
  ads: "all",
  movies: "cms",
  audio: "main",
  streaming: "nodes",
  rooms: "live-rooms",
  users: "directory",
  adult: "queue",
  system: "security",
};

const URL_TAB_RE = /^[a-z0-9_-]{1,40}$/i;

/** Doc ?ws=...&tab=... tu URL de F5 / Back / link sau van mo dung muc Admin. */
function readAdminLocation(user: AdminAuthState["user"]): { ws: AdminWorkspaceId; tab?: string } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const ws = ADMIN_WORKSPACES.find((w) => w.id === params.get("ws"))?.id;
  if (!ws || !canViewWorkspace(user, ws)) return null;
  const tab = params.get("tab");
  return { ws, tab: tab && URL_TAB_RE.test(tab) ? tab : undefined };
}

export function AdminRoot() {
  const [auth, setAuth] = useState<AdminAuthState>(INITIAL_AUTH);
  const [workspace, setWorkspace] = useState<AdminWorkspaceId>("overview");
  const [subTabs, setSubTabs] = useState<Record<AdminWorkspaceId, string>>(DEFAULT_SUB_TABS);
  const [round, setRound] = useState(0);
  const [usersSummary, setUsersSummary] = useState<UsersSummaryStats | null>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const notify = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refresh = useCallback(() => {
    setRound((n) => n + 1);
  }, []);

  const handleNavigate = useCallback(
    (nextWorkspace: AdminWorkspaceId, nextSubTab?: string) => {
      setWorkspace(nextWorkspace);
      const resolvedSubTab =
        nextSubTab ??
        (nextWorkspace === "studio" &&
        !hasAdminPerm(auth.user, "studio", "view") &&
        hasAdminPerm(auth.user, "streaming", "view")
          ? "intro"
          : undefined);
      if (resolvedSubTab) {
        setSubTabs((prev) =>
          prev[nextWorkspace] === resolvedSubTab
            ? prev
            : { ...prev, [nextWorkspace]: resolvedSubTab },
        );
      }
    },
    [auth.user],
  );

  const handleOverviewSubTab = useCallback(
    (tab: OverviewSubTab) => setSubTabs((prev) => ({ ...prev, overview: tab })),
    [],
  );
  const handleStudioSubTab = useCallback(
    (tab: StudioSubTab) => setSubTabs((prev) => ({ ...prev, studio: tab })),
    [],
  );
  const handleAdsSubTab = useCallback(
    (tab: AdsSubTab) => setSubTabs((prev) => ({ ...prev, ads: tab })),
    [],
  );
  const handleMoviesSubTab = useCallback(
    (tab: MoviesSubTab) => setSubTabs((prev) => ({ ...prev, movies: tab })),
    [],
  );
  const handleStreamingSubTab = useCallback(
    (tab: StreamingSubTab) => setSubTabs((prev) => ({ ...prev, streaming: tab })),
    [],
  );
  const handleRoomsSubTab = useCallback(
    (tab: RoomsSubTab) => setSubTabs((prev) => ({ ...prev, rooms: tab })),
    [],
  );
  const handleUsersSubTab = useCallback(
    (tab: UsersSubTab) => setSubTabs((prev) => ({ ...prev, users: tab })),
    [],
  );
  const handleAdultSubTab = useCallback(
    (tab: AdultSubTab) => setSubTabs((prev) => ({ ...prev, adult: tab })),
    [],
  );
  const handleSystemSubTab = useCallback(
    (tab: SystemSubTab) => setSubTabs((prev) => ({ ...prev, system: tab })),
    [],
  );

  const syncAuth = useCallback(async () => {
    try {
      const data = await getAdminAuthStatus();
      setAuth({ loaded: true, ...data });
    } catch {
      setAuth((prev) => ({ ...prev, loaded: true }));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const data = await getAdminAuthStatus();
        if (cancelled) return;
        setAuth({ loaded: true, ...data });
        const fromUrl = data.authenticated ? readAdminLocation(data.user) : null;
        if (fromUrl) {
          setWorkspace(fromUrl.ws);
          const urlTab = fromUrl.tab;
          if (urlTab) setSubTabs((prev) => ({ ...prev, [fromUrl.ws]: urlTab }));
        } else if (
          data.authenticated &&
          data.user &&
          !hasAdminPerm(data.user, "overview", "view")
        ) {
          const first = ADMIN_WORKSPACES.find((w) => canViewWorkspace(data.user, w.id));
          if (first) setWorkspace(first.id);
        }
      } catch {
        if (!cancelled) setAuth((prev) => ({ ...prev, loaded: true }));
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!auth.authenticated || !hasAdminPerm(auth.user, "users", "view")) return;
    let cancelled = false;

    async function loadSummary() {
      try {
        const stats = await getUsersSummary();
        if (!cancelled) setUsersSummary(stats);
      } catch {
        // Bo qua loi tam thoi khi tai thong ke nhanh.
      }
    }

    loadSummary();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadSummary();
      }
    }, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [auth.authenticated, auth.user, round]);

  useEffect(() => {
    if (!auth.authenticated || !auth.user) return;
    const user = auth.user;
    function onPopState() {
      const loc = readAdminLocation(user);
      if (!loc) return;
      const locTab = loc.tab;
      setWorkspace(loc.ws);
      if (locTab) setSubTabs((prev) => ({ ...prev, [loc.ws]: locTab }));
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [auth.authenticated, auth.user]);

  const activeSubTab = subTabs[workspace];
  useEffect(() => {
    if (!auth.authenticated) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("ws") === workspace && params.get("tab") === activeSubTab) return;
    const hadParams = params.has("ws");
    params.set("ws", workspace);
    params.set("tab", activeSubTab);
    const next = `${window.location.pathname}?${params.toString()}`;
    // Lan dau (chua co ?ws) chi thay the, khong them muc lich su thua.
    if (hadParams) window.history.pushState(null, "", next);
    else window.history.replaceState(null, "", next);
  }, [auth.authenticated, workspace, activeSubTab]);

  const handleLogout = useCallback(async () => {
    await logoutAdmin().catch(() => undefined);
    setAuth((prev) => ({ ...prev, authenticated: false, user: null }));
    setUsersSummary(null);
  }, []);

  if (!auth.loaded) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-20">
        <div className="skeleton h-48 rounded-2xl" />
      </div>
    );
  }

  if (!auth.authenticated || !auth.user) {
    return (
      <AdminAuthGate
        auth={auth}
        onAuthenticated={async () => {
          await syncAuth();
          notify("ok", "Đăng nhập quản trị thành công.");
          refresh();
        }}
      />
    );
  }

  const currentUser = auth.user;
  const visibleUsersSummary = hasAdminPerm(currentUser, "users", "view") ? usersSummary : null;
  const activeWorkspace: AdminWorkspaceId = canViewWorkspace(currentUser, workspace)
    ? workspace
    : ADMIN_WORKSPACES.find((w) => canViewWorkspace(currentUser, w.id))?.id ?? "overview";

  return (
    <AdminWorkspaceShell
      user={currentUser}
      activeWorkspace={activeWorkspace}
      activeSubTab={subTabs[activeWorkspace]}
      unreadSupportCount={visibleUsersSummary?.unreadSupportCount ?? 0}
      round={round}
      toast={toast}
      onDismissToast={dismissToast}
      onSelectWorkspace={handleNavigate}
      onRefresh={refresh}
      onLogout={() => void handleLogout()}
      onNotify={notify}
    >
      {!canViewWorkspace(currentUser, activeWorkspace) ? (
        <div className="rounded-2xl border border-border bg-surface/80 p-6 text-xs text-muted">
          Tài khoản hiện tại không có quyền xem bất kỳ phân hệ quản trị nào. Vui lòng liên hệ Super Admin.
        </div>
      ) : activeWorkspace === "overview" ? (
        <OverviewWorkspace
          user={currentUser}
          writable={auth.writable}
          round={round}
          usersSummary={visibleUsersSummary}
          requestedSubTab={subTabs.overview as OverviewSubTab}
          onSubTabChange={handleOverviewSubTab}
          onNotify={notify}
          onRefresh={refresh}
          onNavigate={handleNavigate}
        />
      ) : activeWorkspace === "studio" ? (
        <StudioWorkspace
          user={currentUser}
          round={round}
          requestedSubTab={subTabs.studio as StudioSubTab}
          onSubTabChange={handleStudioSubTab}
          onNotify={notify}
        />
      ) : activeWorkspace === "ads" ? (
        <AdsWorkspace
          user={currentUser}
          round={round}
          requestedSubTab={subTabs.ads as AdsSubTab}
          onSubTabChange={handleAdsSubTab}
          onNotify={notify}
          onRefresh={refresh}
        />
      ) : activeWorkspace === "movies" ? (
        <MoviesWorkspace
          user={currentUser}
          round={round}
          requestedSubTab={subTabs.movies as MoviesSubTab}
          onSubTabChange={handleMoviesSubTab}
          onNotify={notify}
          onRefresh={refresh}
        />
      ) : activeWorkspace === "audio" ? (
        <AudioWorkspace
          user={currentUser}
          round={round}
          onNotify={notify}
          onRefresh={refresh}
        />
      ) : activeWorkspace === "streaming" ? (
        <StreamingWorkspace
          user={currentUser}
          round={round}
          requestedSubTab={subTabs.streaming as StreamingSubTab}
          onSubTabChange={handleStreamingSubTab}
          onNotify={notify}
          onRefresh={refresh}
        />
      ) : activeWorkspace === "rooms" ? (
        <RoomsAndCommunityWorkspace
          user={currentUser}
          round={round}
          requestedSubTab={subTabs.rooms as RoomsSubTab}
          onSubTabChange={handleRoomsSubTab}
          onNotify={notify}
          onRefresh={refresh}
        />
      ) : activeWorkspace === "users" ? (
        <UsersWorkspace
          user={currentUser}
          round={round}
          usersSummary={visibleUsersSummary}
          requestedSubTab={subTabs.users as UsersSubTab}
          onSubTabChange={handleUsersSubTab}
          onNotify={notify}
          onRefresh={refresh}
        />
      ) : activeWorkspace === "adult" ? (
        <AdultWorkspace
          user={currentUser}
          round={round}
          requestedSubTab={subTabs.adult as AdultSubTab}
          onSubTabChange={handleAdultSubTab}
          onNotify={notify}
          onRefresh={refresh}
        />
      ) : (
        <RbacAndSecurityWorkspace
          user={currentUser}
          round={round}
          requestedSubTab={subTabs.system as SystemSubTab}
          onSubTabChange={handleSystemSubTab}
          onNotify={notify}
          onRefresh={refresh}
        />
      )}
    </AdminWorkspaceShell>
  );
}
