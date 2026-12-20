import {
  Suspense,
  lazy,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useMatch,
  useNavigationType,
  useParams,
  type Location,
} from "react-router";
import { TooltipProvider } from "@/components/Tooltip";
import { PwaStatusOverlays } from "@/components/PwaStatusOverlays";
import { VideoDetailLoading } from "@/components/VideoDetailLoading";
import { useAuth } from "@/admin/AuthContext";
import { RequireAuth } from "@/admin/RequireAuth";
import { RequireAdmin } from "@/admin/RequireAdmin";
import {
  loadBackupPage,
  loadCrawlersPage,
  loadDrivesPage,
  loadLogsPage,
  loadSettingsPage,
  loadTelegramPage,
  loadTagsPage,
  loadUsersPage,
  loadVideosPage,
} from "@/admin/adminPageModules";
import { loadVideoDetailPage } from "@/lib/videoDetailRoute";
import { readCachedVideoDetail } from "@/lib/videoDetailCache";
import {
  PageScrollRootProvider,
  scrollPageTo,
  usePageScrollRoot,
} from "@/lib/pageScroll";
import { watchPreviewSettings } from "@/lib/previewSettings";
import { RouteActivityProvider } from "@/lib/routeActivity";
import { useDocumentScrollLock } from "@/lib/useDocumentScrollLock";
import { useNativeBackNavigation } from "@/lib/useNativeBack";
import { rememberVideoReturnPath, routeToPath } from "@/lib/videoReturnPath";
import {
  isVideoListingPath,
  readVideoListingBackground,
} from "@/lib/videoListingBackground";

const HomePage = lazy(() => import("@/pages/HomePage"));
const ListingPage = lazy(() => import("@/pages/ListingPage"));
const ShortsPage = lazy(() => import("@/pages/ShortsPage"));
const UploadPage = lazy(() => import("@/pages/UploadPage"));
const VideoDetailPage = lazy(loadVideoDetailPage);
const SharedVideoPage = lazy(() => import("@/pages/SharedVideoPage"));

// Admin child-route skeletons stay out of the public entry chunk. They are
// fetched together with the layout, so they are ready before a child suspends.
const loadDrivesPageLoading = () => import("@/admin/DrivesPageLoading");
const loadCrawlersPageLoading = () => import("@/admin/CrawlersPageLoading");
const DrivesPageLoading = lazy(() =>
  loadDrivesPageLoading().then((module) => ({ default: module.DrivesPageLoading }))
);
const CrawlersPageLoading = lazy(() =>
  loadCrawlersPageLoading().then((module) => ({ default: module.CrawlersPageLoading }))
);

const AdminLayout = lazy(() => {
  void loadDrivesPageLoading();
  void loadCrawlersPageLoading();
  return import("@/admin/AdminLayout").then((module) => ({
    default: module.AdminLayout,
  }));
});
const LoginPage = lazy(() =>
  import("@/admin/LoginPage").then((module) => ({ default: module.LoginPage }))
);
const DrivesPage = lazy(() =>
  loadDrivesPage().then((module) => ({ default: module.DrivesPage }))
);
const CrawlersPage = lazy(() =>
  loadCrawlersPage().then((module) => ({ default: module.CrawlersPage }))
);
const VideosPage = lazy(() =>
  loadVideosPage().then((module) => ({ default: module.VideosPage }))
);
const TagsPage = lazy(() =>
  loadTagsPage().then((module) => ({ default: module.TagsPage }))
);
const TelegramPage = lazy(() => loadTelegramPage().then(module => ({default: module.TelegramPage})));
const SettingsPage = lazy(() =>
  loadSettingsPage().then((module) => ({ default: module.SettingsPage }))
);
const BackupPage = lazy(() =>
  loadBackupPage().then((module) => ({ default: module.BackupPage }))
);
const UsersPage = lazy(() =>
  loadUsersPage().then((module) => ({ default: module.UsersPage }))
);
const LogsPage = lazy(() =>
  loadLogsPage().then((module) => ({ default: module.LogsPage }))
);

function PageSuspense({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return <Suspense fallback={fallback}>{children}</Suspense>;
}

function VideoReturnPathRecorder() {
  const location = useLocation();

  useEffect(() => {
    rememberVideoReturnPath(routeToPath(location));
  }, [location.pathname, location.search, location.hash]);

  return null;
}

function VideoDetailRoute({ id }: { id?: string }) {
  const { isAdmin } = useAuth();
  const navigationType = useNavigationType();
  const [entryNavigationType] = useState(navigationType);
  const scrollRootRef = usePageScrollRoot();
  const [initialSnapshot] = useState(() => (id ? readCachedVideoDetail(id) : null));
  const [loading, setLoading] = useState(initialSnapshot === null);

  // Reset once per video, before paint. Same-video overlays keep their scroll.
  useLayoutEffect(() => {
    if (entryNavigationType !== "POP") {
      scrollPageTo(scrollRootRef, { top: 0, behavior: "auto" });
    }
  }, [entryNavigationType, scrollRootRef]);

  // Keep the skeleton mounted across both the lazy import and the detail request.
  return (
    <>
      {loading && <VideoDetailLoading isAdmin={isAdmin} />}
      <PageSuspense>
        <VideoDetailPage
          id={id}
          initialSnapshot={initialSnapshot}
          loading={loading}
          setLoading={setLoading}
        />
      </PageSuspense>
    </>
  );
}

function VideoDetailRouteElement() {
  const { id } = useParams();
  return (
    <RequireAuth>
      <VideoDetailRoute key={id} id={id} />
    </RequireAuth>
  );
}

function ListingRoutes({ location }: { location: Location }) {
  return (
    <Routes location={location}>
      <Route
        path="/"
        element={
          <RequireAuth>
            <PageSuspense>
              <HomePage />
            </PageSuspense>
          </RequireAuth>
        }
      />
      <Route
        path="/list"
        element={
          <RequireAuth>
            <PageSuspense>
              <ListingPage />
            </PageSuspense>
          </RequireAuth>
        }
      />
    </Routes>
  );
}

function OtherRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PageSuspense>
            <LoginPage />
          </PageSuspense>
        }
      />

      {/* 一次性分享页公开；具体视频和媒体请求由分享会话单独鉴权。 */}
      <Route
        path="/share"
        element={
          <PageSuspense>
            <SharedVideoPage />
          </PageSuspense>
        }
      />

      {/* 主站需要登录 */}
      <Route
        path="/shorts"
        element={
          <RequireAuth>
            <PageSuspense>
              <ShortsPage />
            </PageSuspense>
          </RequireAuth>
        }
      />
      <Route
        path="/upload"
        element={
          <RequireAuth>
            <RequireAdmin>
              <PageSuspense>
                <UploadPage />
              </PageSuspense>
            </RequireAdmin>
          </RequireAuth>
        }
      />
      <Route
        path="/video/:id"
        element={<VideoDetailRouteElement />}
      />

      {/* 管理后台也需要登录+管理员权限 */}
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <RequireAdmin>
              <PageSuspense>
                <AdminLayout />
              </PageSuspense>
            </RequireAdmin>
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/admin/drives" replace />} />
        <Route
          path="drives"
          element={
            <PageSuspense fallback={<PageSuspense><DrivesPageLoading /></PageSuspense>}>
              <DrivesPage />
            </PageSuspense>
          }
        />
        <Route
          path="crawlers"
          element={
            <PageSuspense fallback={<PageSuspense><CrawlersPageLoading /></PageSuspense>}>
              <CrawlersPage />
            </PageSuspense>
          }
        />
        <Route
          path="videos"
          element={
            <PageSuspense>
              <VideosPage />
            </PageSuspense>
          }
        />
        <Route
          path="tags"
          element={
            <PageSuspense>
              <TagsPage />
            </PageSuspense>
          }
        />
        <Route path="telegram" element={<PageSuspense><TelegramPage /></PageSuspense>} />
        <Route
          path="settings"
          element={
            <PageSuspense>
              <SettingsPage />
            </PageSuspense>
          }
        />
        <Route path="theme" element={<Navigate to="/admin/drives" replace />} />
        <Route
          path="backup"
          element={
            <PageSuspense>
              <BackupPage />
            </PageSuspense>
          }
        />
        <Route
          path="users"
          element={
            <PageSuspense>
              <UsersPage />
            </PageSuspense>
          }
        />
        <Route
          path="logs"
          element={
            <PageSuspense>
              <LogsPage />
            </PageSuspense>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/**
 * The retained listing location is rebuilt from history state on every App
 * render. Keep one object per history entry so the memoized listing surface
 * (and every card reading the location) does not rerender behind the detail.
 */
function useStableListingLocation(next: Location | null): Location | null {
  const ref = useRef(next);
  const previous = ref.current;
  if (
    !next || !previous ||
    previous.key !== next.key ||
    previous.pathname !== next.pathname ||
    previous.search !== next.search ||
    previous.hash !== next.hash
  ) {
    ref.current = next;
  }
  return ref.current;
}

const RetainedListingSurface = memo(function RetainedListingSurface({
  location,
  active,
}: {
  location: Location;
  active: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (rootRef.current) rootRef.current.inert = !active;
  }, [active]);

  return (
    <div
      ref={rootRef}
      className="app-primary-route"
      aria-hidden={!active ? true : undefined}
    >
      <RouteActivityProvider active={active}>
        {/*
         * Always pass an explicit location so React Router's provider shape is
         * stable when the detail surface opens. The listing route therefore
         * keeps the same React instance without relying on router internals.
         */}
        <ListingRoutes location={location} />
      </RouteActivityProvider>
    </div>
  );
});

function VideoDetailForeground() {
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const returnTitleRef = useRef(document.title);

  // The listing remains the document underneath this fixed foreground. Freeze
  // its exact scroll position until the detail history layer is removed.
  useDocumentScrollLock(true);

  useEffect(() => {
    return () => {
      // The retained listing does not remount, so its title effect will not
      // rerun when the foreground history layer disappears.
      document.title = returnTitleRef.current;
    };
  }, []);

  return (
    <div
      ref={scrollRootRef}
      className="video-detail-foreground"
      data-video-detail-foreground
    >
      <PageScrollRootProvider scrollRootRef={scrollRootRef}>
        <Routes>
          <Route
            path="/video/:id"
            element={<VideoDetailRouteElement />}
          />
        </Routes>
      </PageScrollRootProvider>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  const { status } = useAuth();
  const videoDetailMatch = useMatch("/video/:id");
  useNativeBackNavigation();
  const shouldSyncPreviews = status === "authed" &&
    (isVideoListingPath(location.pathname) || videoDetailMatch !== null);
  useEffect(() => {
    if (shouldSyncPreviews) return watchPreviewSettings();
  }, [shouldSyncPreviews]);

  const listingBackground = location.pathname.startsWith("/video/")
    ? readVideoListingBackground(location.state)
    : null;
  const activeListingLocation = isVideoListingPath(location.pathname)
    ? location
    : null;
  const listingLocation = useStableListingLocation(
    listingBackground ?? activeListingLocation
  );

  return (
    <TooltipProvider>
      <VideoReturnPathRecorder />
      <PwaStatusOverlays />
      {listingLocation ? (
        <RetainedListingSurface
          location={listingLocation}
          active={listingBackground === null}
        />
      ) : (
        <OtherRoutes />
      )}
      {listingBackground && <VideoDetailForeground />}
    </TooltipProvider>
  );
}
