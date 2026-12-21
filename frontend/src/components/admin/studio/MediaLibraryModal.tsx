"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { CloseIcon, FilmIcon, SearchIcon, TrashIcon } from "@/components/ui/icons";

import {
  AdminApiError,
  deleteMediaAsset,
  getAdminArtworkGallery,
  listMediaAssets,
  mirrorAdminArtwork,
  replaceMediaAsset,
  searchAdminArtworks,
  uploadMediaAsset,
} from "../shared/admin-api";
import type {
  ArtworkAsset,
  ArtworkCandidate,
  ArtworkGalleryResponse,
  ArtworkMovieHint,
  ArtworkSlotRole,
  MediaAssetItem,
} from "../shared/admin-types";
import { formatFileSize } from "../shared/studio-defaults";

type MediaFolder =
  | "images/pc"
  | "images/mobile"
  | "images/logos"
  | "images/other"
  | "videos/pc"
  | "videos/mobile"
  | "subtitles";

const FOLDER_OPTIONS: ReadonlyArray<{
  value: MediaFolder;
  label: string;
  kind: "image" | "video" | "other";
}> = [
  { value: "images/pc", label: "Ảnh PC", kind: "image" },
  { value: "images/mobile", label: "Ảnh Mobile", kind: "image" },
  { value: "images/logos", label: "Logo", kind: "image" },
  { value: "images/other", label: "Ảnh khác", kind: "image" },
  { value: "videos/pc", label: "Video PC", kind: "video" },
  { value: "videos/mobile", label: "Video Mobile", kind: "video" },
  { value: "subtitles", label: "Phụ đề", kind: "other" },
];

const VIDEO_FILE_ACCEPT = ".mp4,.webm,.mov,.m4v,.mkv,.avi,.ts,.ogv,video/*";

function isVideoUploadFile(file: File): boolean {
  return (
    file.type.startsWith("video/") ||
    /\.(mp4|webm|mov|m4v|mkv|avi|ts|ogv)$/i.test(file.name)
  );
}

function resolveAssetFolder(asset: MediaAssetItem): string | undefined {
  if (asset.folder) return asset.folder;
  const rel = asset.relativePath;
  if (rel && rel.includes("/")) {
    return rel.split("/").slice(0, -1).join("/");
  }
  return undefined;
}

function labelForFolder(folder?: string): string {
  if (!folder) return "Thư mục gốc";
  return FOLDER_OPTIONS.find((f) => f.value === folder)?.label ?? folder;
}

interface MediaLibraryModalProps {
  open: boolean;
  acceptKind?: "all" | "image" | "video";
  slotRole?: ArtworkSlotRole;
  targetFolder?: MediaFolder;
  movieHint?: ArtworkMovieHint;
  title?: string;
  canUpload: boolean;
  canDelete: boolean;
  onClose: () => void;
  onSelect: (asset: MediaAssetItem) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function MediaLibraryModal({
  open,
  acceptKind = "all",
  slotRole,
  targetFolder,
  movieHint,
  title = "Thư viện Media & Kho ảnh Phim",
  canUpload,
  canDelete,
  onClose,
  onSelect,
  onNotify,
}: MediaLibraryModalProps) {
  if (!open) return null;

  const hintKey = `${movieHint?.tmdbId ?? ""}:${movieHint?.imdbId ?? ""}:${movieHint?.originName ?? movieHint?.title ?? ""}`;

  return (
    <MediaLibraryInner
      key={`${acceptKind}-${slotRole ?? "none"}-${targetFolder ?? "none"}-${title}-${hintKey}`}
      acceptKind={acceptKind}
      slotRole={slotRole}
      targetFolder={targetFolder}
      movieHint={movieHint}
      title={title}
      canUpload={canUpload}
      canDelete={canDelete}
      onClose={onClose}
      onSelect={onSelect}
      onNotify={onNotify}
    />
  );
}

type ArtworkGroup = "backdrop" | "poster" | "logo";
type UploadResizePreset = "original" | "hero_1920" | "poster_800" | "logo_800";

const SOURCE_LABELS: Record<string, string> = {
  tmdb: "TMDB",
  cinemeta: "Cinemeta / Metahub",
  live_metahub: "Live Metahub HD",
  tvmaze: "TVMaze HD",
  kitsu: "Kitsu Anime",
  anilist: "AniList",
  shikimori: "Shikimori",
  imdb: "IMDb CDN",
  itunes: "Apple iTunes HD",
  wikipedia: "Wikipedia HD",
  commons: "Wikimedia Commons",
  kkphim: "Kho KKPhim",
  nguonc: "Kho NguonC",
};

function labelForSource(src?: string | null): string {
  const key = (src ?? "").toLowerCase();
  return SOURCE_LABELS[key] ?? (src ? src.toUpperCase() : "IMDb / Metahub");
}

async function resizeImageFileForUpload(file: File, preset: UploadResizePreset): Promise<File> {
  if (preset === "original" || !file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") {
    return file;
  }
  const target =
    preset === "hero_1920"
      ? { maxW: 1920, maxH: 1080 }
      : preset === "poster_800"
        ? { maxW: 800, maxH: 1200 }
        : { maxW: 800, maxH: 450 };

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode"));
      el.src = bitmapUrl;
    });
    const ratio = Math.min(target.maxW / img.naturalWidth, target.maxH / img.naturalHeight);
    const nextW = Math.max(1, Math.round(img.naturalWidth * (ratio > 0 ? ratio : 1)));
    const nextH = Math.max(1, Math.round(img.naturalHeight * (ratio > 0 ? ratio : 1)));
    const canvas = document.createElement("canvas");
    canvas.width = nextW;
    canvas.height = nextH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, nextW, nextH);
    const outType = file.type === "image/png" || preset === "logo_800" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outType, outType === "image/jpeg" ? 0.9 : undefined),
    );
    if (!blob) return file;
    const base = file.name.replace(/\.[^.]+$/, "");
    const ext = outType === "image/png" ? "png" : "jpg";
    return new File([blob], `${base}-${nextW}x${nextH}.${ext}`, { type: outType });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

function initialArtworkGroup(role?: ArtworkSlotRole): ArtworkGroup {
  if (role === "poster") return "poster";
  if (role === "logo") return "logo";
  return "backdrop";
}

function MediaLibraryInner({
  acceptKind,
  slotRole,
  targetFolder,
  movieHint,
  title,
  canUpload,
  canDelete,
  onClose,
  onSelect,
  onNotify,
}: Omit<MediaLibraryModalProps, "open"> & { acceptKind: "all" | "image" | "video" }) {
  const defaultArtworkMode =
    slotRole === "backdrop" || slotRole === "poster" || slotRole === "logo";
  const [sourceTab, setSourceTab] = useState<"artwork" | "library">(
    defaultArtworkMode ? "artwork" : "library",
  );

  // State thu vien noi bo
  const [items, setItems] = useState<MediaAssetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [replacingKey, setReplacingKey] = useState<string | null>(null);
  const [uploadPreset, setUploadPreset] = useState<UploadResizePreset>("original");
  const [uploadFolder, setUploadFolder] = useState<MediaFolder>(
    targetFolder ?? (acceptKind === "video" ? "videos/pc" : "images/other"),
  );
  const [trimPreview, setTrimPreview] = useState(true);
  const [muteAudio, setMuteAudio] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<"all" | "image" | "video">(acceptKind);
  const [folderFilter, setFolderFilter] = useState<"all" | MediaFolder>(targetFolder ?? "all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<MediaAssetItem | null>(null);

  // State kho anh TMDB / IMDb / Cinemeta
  const cleanOrigin =
    movieHint?.originName && !/^Năm\s+\d{4}$/i.test(movieHint.originName.trim())
      ? movieHint.originName.trim()
      : "";
  const initialQuery =
    movieHint?.imdbId?.trim() ||
    cleanOrigin ||
    movieHint?.title?.trim() ||
    "";
  const hintImdbId = movieHint?.imdbId;
  const hintTmdbId = movieHint?.tmdbId;
  const hintTmdbType = movieHint?.tmdbType;
  const hintYear = movieHint?.year;
  const shouldPreload = acceptKind !== "video" && Boolean(initialQuery || hintTmdbId);
  const [artQuery, setArtQuery] = useState(initialQuery);
  const [artGroup, setArtGroup] = useState<ArtworkGroup>(initialArtworkGroup(slotRole));
  const [langFilter, setLangFilter] = useState<"all" | "null" | "vi" | "en">("all");
  const [mirrorToServer, setMirrorToServer] = useState(false);
  const [artSearching, setArtSearching] = useState(shouldPreload);
  const [artLoadingGallery, setArtLoadingGallery] = useState(false);
  const [mirroringUrl, setMirroringUrl] = useState<string | null>(null);
  const [tmdbConfigured, setTmdbConfigured] = useState(false);
  const [candidates, setCandidates] = useState<ArtworkCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<ArtworkCandidate | null>(null);
  const [gallery, setGallery] = useState<ArtworkGalleryResponse | null>(null);
  const [artError, setArtError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadLibrary() {
      try {
        const list = await listMediaAssets();
        if (!cancelled) {
          setItems(Array.isArray(list) ? list : []);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được thư viện media.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadLibrary();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadCandidateGallery = useCallback(async (cand: ArtworkCandidate) => {
    setSelectedCandidate(cand);
    setArtLoadingGallery(true);
    setArtError(null);
    setSourceFilter("all");
    try {
      const res = await getAdminArtworkGallery({
        source: cand.source,
        type: cand.mediaType,
        id: cand.id,
        q: cand.title || undefined,
      });
      setGallery(res);
      setTmdbConfigured(res.tmdbConfigured);
    } catch (err) {
      setArtError(err instanceof Error ? err.message : "Không tải được danh sách ảnh phim.");
      setGallery(null);
    } finally {
      setArtLoadingGallery(false);
    }
  }, []);

  const runArtworkSearch = useCallback(
    async (keywordOverride?: string, yearOverride?: number | null) => {
      const q = (keywordOverride ?? artQuery).trim();
      const hasId = Boolean(hintTmdbId || hintImdbId);
      if (!q && !hasId) {
        setCandidates([]);
        setGallery(null);
        return;
      }
      setArtSearching(true);
      setArtError(null);
      try {
        const isImdb = /^tt\d+$/i.test(q);
        const res = await searchAdminArtworks({
          q: isImdb ? undefined : q,
          imdbId: isImdb ? q : (hintImdbId ?? undefined),
          tmdbId: !keywordOverride && hintTmdbId ? hintTmdbId : undefined,
          type: !keywordOverride && hintTmdbType ? hintTmdbType : "all",
          year: yearOverride ?? hintYear ?? undefined,
        });
        setTmdbConfigured(res.tmdbConfigured);
        setCandidates(res.items);
        if (res.items.length > 0) {
          await loadCandidateGallery(res.items[0]);
        } else {
          setSelectedCandidate(null);
          setGallery(null);
        }
      } catch (err) {
        setArtError(err instanceof Error ? err.message : "Không tìm được phim trên kho ảnh.");
      } finally {
        setArtSearching(false);
      }
    },
    [artQuery, hintImdbId, hintTmdbId, hintTmdbType, hintYear, loadCandidateGallery],
  );

  // Tu dong tim kiem kho anh ngay khi mo modal tu 1 slide/phim da co ten hoac ID.
  useEffect(() => {
    if (!shouldPreload) return;
    let cancelled = false;
    async function preloadArtwork() {
      try {
        const q = initialQuery.trim();
        const isImdb = /^tt\d+$/i.test(q);
        const res = await searchAdminArtworks({
          q: isImdb ? undefined : q,
          imdbId: isImdb ? q : (hintImdbId ?? undefined),
          tmdbId: hintTmdbId ?? undefined,
          type: hintTmdbType ?? "all",
          year: hintYear ?? undefined,
        });
        if (cancelled) return;
        setTmdbConfigured(res.tmdbConfigured);
        setCandidates(res.items);
        if (res.items.length > 0) {
          const first = res.items[0];
          setSelectedCandidate(first);
          setArtLoadingGallery(true);
          try {
            const gal = await getAdminArtworkGallery({
              source: first.source,
              type: first.mediaType,
              id: first.id,
              q: first.title || q || undefined,
            });
            if (!cancelled) {
              setGallery(gal);
              setTmdbConfigured(gal.tmdbConfigured);
            }
          } catch (galErr) {
            if (!cancelled) {
              setArtError(galErr instanceof Error ? galErr.message : "Không tải được danh sách ảnh phim.");
              setGallery(null);
            }
          } finally {
            if (!cancelled) setArtLoadingGallery(false);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setArtError(err instanceof Error ? err.message : "Không tìm được phim trên kho ảnh.");
        }
      } finally {
        if (!cancelled) setArtSearching(false);
      }
    }
    void preloadArtwork();
    return () => {
      cancelled = true;
    };
  }, [hintImdbId, hintTmdbId, hintTmdbType, hintYear, initialQuery, shouldPreload]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleUploadFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const rawFile = event.target.files?.[0];
      event.target.value = "";
      if (!rawFile || !canUpload || uploading) return;
      const isVideo = isVideoUploadFile(rawFile);
      setUploading(true);
      try {
        const fileToSend = isVideo ? rawFile : await resizeImageFileForUpload(rawFile, uploadPreset);
        const asset = await uploadMediaAsset(
          fileToSend,
          isVideo ? trimPreview : false,
          uploadFolder,
          isVideo ? muteAudio : false,
        );
        setItems((prev) => [asset, ...prev]);
        setFolderFilter((prev) => (prev === "all" || prev === uploadFolder ? prev : uploadFolder));
        onNotify(
          "ok",
          isVideo && asset.trimmedPreview
            ? `Đã tải lên & nén preview 25s: ${asset.originalName}`
            : `Đã tải lên: ${asset.originalName}`,
        );
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Tải tệp lên thất bại.");
      } finally {
        setUploading(false);
      }
    },
    [canUpload, muteAudio, onNotify, trimPreview, uploadFolder, uploadPreset, uploading],
  );

  const triggerReplace = useCallback(
    (asset: MediaAssetItem) => {
      if (!canUpload || replacingKey) return;
      replaceTargetRef.current = asset;
      const input = replaceInputRef.current;
      if (!input) return;
      input.accept = asset.mediaKind === "video" ? VIDEO_FILE_ACCEPT : "image/*";
      input.value = "";
      input.click();
    },
    [canUpload, replacingKey],
  );

  const handleReplaceFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const target = replaceTargetRef.current;
      const rawFile = event.target.files?.[0];
      event.target.value = "";
      if (!target || !rawFile || !canUpload) {
        replaceTargetRef.current = null;
        return;
      }
      const targetKey = target.relativePath || target.fileName;
      const isVideo = isVideoUploadFile(rawFile) || target.mediaKind === "video";
      setReplacingKey(targetKey);
      try {
        const fileToSend = isVideo ? rawFile : await resizeImageFileForUpload(rawFile, uploadPreset);
        const updated = await replaceMediaAsset(
          targetKey,
          fileToSend,
          isVideo ? trimPreview : false,
          isVideo ? muteAudio : false,
        );
        setItems((prev) =>
          prev.map((item) => ((item.relativePath || item.fileName) === targetKey ? updated : item)),
        );
        onNotify("ok", `Đã thay tệp: ${updated.originalName}`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Thay tệp thất bại.");
      } finally {
        setReplacingKey(null);
        replaceTargetRef.current = null;
      }
    },
    [canUpload, muteAudio, onNotify, trimPreview, uploadPreset],
  );

  const handleDelete = useCallback(
    async (asset: MediaAssetItem) => {
      if (!canDelete) return;
      const key = asset.relativePath || asset.fileName;
      try {
        await deleteMediaAsset(key);
        setItems((prev) => prev.filter((item) => (item.relativePath || item.fileName) !== key));
        onNotify("ok", `Đã xoá ${asset.originalName}.`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được tệp.");
      }
    },
    [canDelete, onNotify],
  );

  const handlePickArtwork = useCallback(
    async (art: ArtworkAsset) => {
      if (mirroringUrl) return;
      if (!mirrorToServer || !canUpload) {
        onSelect({
          id: `ext-${Date.now()}`,
          fileName: art.filePath ?? art.fullUrl,
          originalName: selectedCandidate?.title ?? "Artwork",
          mediaKind: "image",
          mimeType: art.type === "logo" ? "image/png" : "image/jpeg",
          sizeBytes: 0,
          trimmedPreview: false,
          publicUrl: art.fullUrl,
          uploadedBy: art.source,
          createdAt: new Date().toISOString(),
        });
        onClose();
        return;
      }

      setMirroringUrl(art.fullUrl);
      try {
        const baseName = `${selectedCandidate?.title ?? "film"}-${art.type}`.replace(/[^a-zA-Z0-9_-]+/g, "-");
        const saved = await mirrorAdminArtwork(art.fullUrl, baseName, uploadFolder);
        setItems((prev) => [saved, ...prev]);
        onNotify("ok", `Đã tải ảnh về máy chủ: ${saved.publicUrl}`);
        onSelect(saved);
        onClose();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tải được ảnh về máy chủ.");
      } finally {
        setMirroringUrl(null);
      }
    },
    [canUpload, mirrorToServer, mirroringUrl, onClose, onNotify, onSelect, selectedCandidate, uploadFolder],
  );

  const visibleFolderPills = useMemo(() => {
    const base = FOLDER_OPTIONS.filter((f) => {
      if (f.value === "subtitles") return false;
      if (acceptKind === "video") return f.kind === "video";
      if (acceptKind === "image") return f.kind === "image";
      return true;
    });
    return base;
  }, [acceptKind]);

  const selectFolderPill = useCallback(
    (next: "all" | MediaFolder) => {
      setFolderFilter(next);
      if (next === "all") {
        setKindFilter(acceptKind);
        return;
      }
      const meta = FOLDER_OPTIONS.find((f) => f.value === next);
      if (meta?.kind === "video") setKindFilter("video");
      else if (meta?.kind === "image") setKindFilter("image");
    },
    [acceptKind],
  );

  const filteredLocal = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (kindFilter !== "all" && item.mediaKind !== kindFilter) return false;
      if (folderFilter !== "all") {
        const assetFolder = resolveAssetFolder(item);
        if (assetFolder !== folderFilter) return false;
      }
      if (!q) return true;
      return (
        item.originalName.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        (item.relativePath ?? "").toLowerCase().includes(q)
      );
    });
  }, [folderFilter, items, kindFilter, query]);

  const activeArtGroupList = useMemo(() => {
    if (!gallery) return [];
    return artGroup === "backdrop"
      ? gallery.backdrops
      : artGroup === "poster"
        ? gallery.posters
        : gallery.logos;
  }, [artGroup, gallery]);

  const availableSources = useMemo(() => {
    const uniq = new Set<string>();
    for (const a of activeArtGroupList) {
      if (a.source) uniq.add(a.source);
    }
    return Array.from(uniq);
  }, [activeArtGroupList]);

  const activeArtList = useMemo(() => {
    return activeArtGroupList.filter((a) => {
      const matchLang = langFilter === "all" || (a.language ?? "null").toLowerCase() === langFilter;
      const matchSource = sourceFilter === "all" || a.source === sourceFilter;
      return matchLang && matchSource;
    });
  }, [activeArtGroupList, langFilter, sourceFilter]);

  const fileAccept =
    acceptKind === "image"
      ? "image/*"
      : acceptKind === "video"
        ? VIDEO_FILE_ACCEPT
        : `image/*,${VIDEO_FILE_ACCEPT}`;

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div onClick={onClose} className="fixed inset-0 bg-black/75 backdrop-blur-xs" aria-hidden="true" />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div>
            <h3 className="text-base font-bold text-fg">{title}</h3>
            <p className="mt-0.5 text-xs text-muted">
              {acceptKind !== "video"
                ? "Tìm Backdrop (16:9), Poster (4:5), Logo PNG từ TMDB / IMDb hoặc chọn tệp đã tải lên."
                : "Chọn hoặc tải video preview MP4/WebM lưu tại /app/data của Backend."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {acceptKind !== "video" && (
              <div className="inline-flex rounded-full border border-border bg-canvas p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSourceTab("artwork")}
                  className={`rounded-full px-3 py-1 font-semibold transition ${
                    sourceTab === "artwork" ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  Kho ảnh TMDB / IMDb
                </button>
                <button
                  type="button"
                  onClick={() => setSourceTab("library")}
                  className={`rounded-full px-3 py-1 font-semibold transition ${
                    sourceTab === "library" ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  Thư viện đã tải lên ({items.length})
                </button>
              </div>
            )}
            <button type="button" onClick={onClose} aria-label="Đóng thư viện" className="grid size-8 place-items-center rounded-full bg-chip text-fg hover:bg-chip-hover">
              <CloseIcon width={16} height={16} />
            </button>
          </div>
        </header>

        {sourceTab === "artwork" && acceptKind !== "video" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="space-y-2.5 border-b border-border bg-canvas/45 px-5 py-3 text-xs">
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  void runArtworkSearch(artQuery, null);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <div className="relative min-w-[220px] flex-1">
                  <SearchIcon width={14} height={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    value={artQuery}
                    onChange={(e) => setArtQuery(e.target.value)}
                    placeholder="Gõ tên phim (vd: Doraemon, Dog Man) hoặc IMDb ID (tt...)…"
                    className="w-full rounded-xl border border-border bg-canvas py-1.5 pl-8 pr-3 text-fg outline-none focus:border-brand/60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={artSearching}
                  className="rounded-xl bg-brand px-3.5 py-1.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-50"
                >
                  {artSearching ? "Đang tìm…" : "Tìm ảnh phim"}
                </button>
                <span className="rounded-full border border-border bg-surface px-2.5 py-1 text-[10px] font-semibold text-muted">
                  {tmdbConfigured ? "TMDB + 10+ Nguồn HD" : "10+ Nguồn công khai HD"}
                </span>
              </form>

              {candidates.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {candidates.map((cand) => {
                    const active =
                      selectedCandidate?.id === cand.id && selectedCandidate?.mediaType === cand.mediaType;
                    return (
                      <button
                        key={`${cand.source}-${cand.mediaType}-${cand.id}`}
                        type="button"
                        onClick={() => void loadCandidateGallery(cand)}
                        className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                          active
                            ? "border-brand bg-brand/20 text-brand"
                            : "border-border bg-surface text-muted hover:text-fg"
                        }`}
                      >
                        {cand.title}
                        {cand.year ? ` (${cand.year})` : ""}
                        {cand.imdbId ? ` · ${cand.imdbId}` : ""}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["backdrop", `Ảnh ngang 16:9 (${gallery?.backdrops.length ?? 0})`],
                      ["poster", `Ảnh dọc Poster (${gallery?.posters.length ?? 0})`],
                      ["logo", `Logo PNG (${gallery?.logos.length ?? 0})`],
                    ] as const
                  ).map(([g, label]) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setArtGroup(g)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                        artGroup === g ? "bg-brand text-brand-fg" : "border border-border bg-surface text-muted hover:text-fg"
                      }`}
                    >
                      {label}
                    </button>
                  ))}

                  <select
                    value={langFilter}
                    onChange={(e) => setLangFilter(e.target.value as "all" | "null" | "vi" | "en")}
                    aria-label="Lọc ngôn ngữ ảnh"
                    className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] text-fg"
                  >
                    <option value="all">Mọi ngôn ngữ</option>
                    <option value="null">Không chữ (Textless)</option>
                    <option value="vi">Tiếng Việt (vi)</option>
                    <option value="en">Tiếng Anh (en)</option>
                  </select>

                  {availableSources.length > 1 && (
                    <select
                      value={sourceFilter}
                      onChange={(e) => setSourceFilter(e.target.value)}
                      aria-label="Lọc nguồn ảnh"
                      className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] text-fg"
                    >
                      <option value="all">Mọi nguồn ({availableSources.length})</option>
                      {availableSources.map((src) => (
                        <option key={src} value={src}>
                          {labelForSource(src)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {canUpload && (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    <input
                      type="checkbox"
                      checked={mirrorToServer}
                      onChange={(e) => setMirrorToServer(e.target.checked)}
                    />
                    Tải về lưu trên server của tôi (/api/media)
                  </label>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {artSearching || artLoadingGallery ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="skeleton h-32 rounded-xl" />
                  ))}
                </div>
              ) : artError ? (
                <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">{artError}</p>
              ) : activeArtList.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center text-xs text-muted">
                  Chưa có ảnh ở nhóm này. Hãy thử gõ tên gốc tiếng Anh hoặc nhập mã IMDb (`tt...`) để tra cứu.
                </div>
              ) : (
                <div
                  className={`grid gap-3 ${
                    artGroup === "poster"
                      ? "grid-cols-2 sm:grid-cols-4 md:grid-cols-5"
                      : "grid-cols-1 sm:grid-cols-2 md:grid-cols-3"
                  }`}
                >
                  {activeArtList.map((art, idx) => {
                    const isMirroring = mirroringUrl === art.fullUrl;
                    return (
                      <div
                        key={`${art.fullUrl}-${idx}`}
                        className="group flex flex-col overflow-hidden rounded-xl border border-border bg-canvas/70 transition hover:border-brand/60"
                      >
                        <div
                          className={`relative overflow-hidden ${
                            artGroup === "poster"
                              ? "aspect-[2/3]"
                              : artGroup === "logo"
                                ? "aspect-video bg-[linear-gradient(45deg,#181a22_25%,transparent_25%),linear-gradient(-45deg,#181a22_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#181a22_75%),linear-gradient(-45deg,transparent_75%,#181a22_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] bg-[#101218] p-4"
                                : "aspect-video bg-black/50"
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={art.previewUrl || art.fullUrl}
                            alt={selectedCandidate?.title ?? art.type}
                            loading="lazy"
                            className={`size-full ${artGroup === "logo" ? "object-contain" : "object-cover"}`}
                          />
                          <span className="absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {art.width && art.height ? `${art.width}×${art.height}` : art.type.toUpperCase()}
                            {art.language && art.language !== "null" ? ` · ${art.language.toUpperCase()}` : ""}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 p-2.5 text-[11px]">
                          <span className="truncate text-[10px] font-medium text-muted">
                            {labelForSource(art.source)}
                          </span>
                          <button
                            type="button"
                            disabled={Boolean(mirroringUrl)}
                            onClick={() => void handlePickArtwork(art)}
                            className="rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-brand-fg hover:brightness-110 disabled:opacity-50"
                          >
                            {isMirroring ? "Đang lưu…" : mirrorToServer && canUpload ? "Tải & Chọn" : "Chọn dùng"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <input ref={replaceInputRef} type="file" hidden accept={fileAccept} onChange={handleReplaceFile} />
            <div className="space-y-2.5 border-b border-border bg-canvas/40 px-5 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {acceptKind === "all" &&
                    ([["all", "Tất cả"], ["image", "Hình ảnh"], ["video", "Video"]] as const).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setKindFilter(k)}
                        className={`rounded-full px-3 py-1.5 font-semibold transition ${
                          kindFilter === k ? "bg-brand text-brand-fg" : "border border-border bg-surface text-muted hover:text-fg"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  <div className="relative">
                    <SearchIcon width={14} height={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Lọc tên tệp…" className="w-44 rounded-full border border-border bg-canvas py-1.5 pl-8 pr-3 text-fg outline-none focus:border-brand/60" />
                  </div>
                </div>

                {canUpload && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={uploadFolder}
                      onChange={(e) => setUploadFolder(e.target.value as MediaFolder)}
                      aria-label="Thư mục lưu tệp"
                      className="rounded-full border border-border bg-canvas px-2.5 py-1.5 text-[11px] text-fg"
                    >
                      {FOLDER_OPTIONS.map((f) => (
                        <option key={f.value} value={f.value}>
                          Lưu vào: {f.label}
                        </option>
                      ))}
                    </select>
                    {acceptKind !== "image" && (
                      <>
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                          <input type="checkbox" checked={trimPreview} onChange={(e) => setTrimPreview(e.target.checked)} />
                          Cắt &amp; nén video preview 25s (giữ âm thanh)
                        </label>
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                          <input type="checkbox" checked={muteAudio} onChange={(e) => setMuteAudio(e.target.checked)} />
                          Xoá âm thanh (tắt tiếng)
                        </label>
                      </>
                    )}
                    {acceptKind !== "video" && (
                      <select
                        value={uploadPreset}
                        onChange={(e) => setUploadPreset(e.target.value as UploadResizePreset)}
                        aria-label="Kích thước ảnh khi tải lên"
                        className="rounded-full border border-border bg-canvas px-2.5 py-1.5 text-[11px] text-fg"
                      >
                        <option value="original">Giữ nguyên kích thước</option>
                        <option value="hero_1920">Chuẩn Hero 1920×1080</option>
                        <option value="poster_800">Chuẩn Poster 800×1200</option>
                        <option value="logo_800">Chuẩn Logo PNG 800px</option>
                      </select>
                    )}
                    <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-bold text-brand-fg transition hover:brightness-110 ${uploading ? "pointer-events-none opacity-55" : ""}`}>
                      <span>{uploading ? "Đang tải lên…" : "+ Tải tệp mới"}</span>
                      <input type="file" accept={fileAccept} disabled={uploading} onChange={handleUploadFile} className="hidden" />
                    </label>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => selectFolderPill("all")}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    folderFilter === "all"
                      ? "bg-brand text-brand-fg"
                      : "border border-border bg-surface text-muted hover:text-fg"
                  }`}
                >
                  {acceptKind === "video" ? "Tất cả Video" : "Tất cả thư mục"}
                </button>
                {visibleFolderPills.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => selectFolderPill(f.value)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      folderFilter === f.value
                        ? "bg-brand text-brand-fg"
                        : "border border-border bg-surface text-muted hover:text-fg"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {loading ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-36 rounded-xl" />)}
                </div>
              ) : error ? (
                <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">{error}</p>
              ) : filteredLocal.length === 0 ? (
                <div className="space-y-3 rounded-2xl border border-dashed border-border p-10 text-center text-xs text-muted">
                  <p>Chưa có tệp nào phù hợp trong mục đang lọc.</p>
                  {folderFilter !== "all" && (
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => selectFolderPill("all")}
                        className="rounded-full border border-border bg-surface px-3 py-1.5 font-semibold text-fg hover:border-brand/50"
                      >
                        {acceptKind === "video" ? "Xem Tất cả Video" : "Xem Tất cả thư mục"}
                      </button>
                      {folderFilter === "videos/mobile" && (
                        <button
                          type="button"
                          onClick={() => selectFolderPill("videos/pc")}
                          className="rounded-full border border-brand/50 bg-brand/15 px-3 py-1.5 font-semibold text-brand hover:bg-brand/25"
                        >
                          Dùng video từ Video PC
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {filteredLocal.map((asset) => {
                    const assetKey = asset.relativePath || asset.fileName;
                    const assetFolder = resolveAssetFolder(asset);
                    const isReplacing = replacingKey === assetKey;
                    return (
                      <div key={assetKey} className="group flex flex-col overflow-hidden rounded-xl border border-border bg-canvas/70 transition hover:border-brand/55">
                        <div className="relative aspect-video bg-black/50">
                          {asset.mediaKind === "video" ? (
                            <video src={asset.publicUrl} controls playsInline preload="metadata" className="size-full object-cover" />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={asset.publicUrl} alt={asset.originalName} loading="lazy" className="size-full object-cover" />
                          )}
                          <span className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {asset.mediaKind === "video" && <FilmIcon width={11} height={11} />}
                            {asset.trimmedPreview ? "Preview 25s" : asset.mediaKind.toUpperCase()}
                          </span>
                          <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                            {labelForFolder(assetFolder)}
                          </span>
                        </div>
                        <div className="flex flex-1 flex-col justify-between gap-2 p-2.5 text-[11px]">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-fg" title={asset.originalName}>{asset.originalName}</p>
                            <p className="text-[10px] text-muted">{formatFileSize(asset.sizeBytes)} · {asset.uploadedBy}</p>
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            <button type="button" onClick={() => { onSelect(asset); onClose(); }} className="flex-1 rounded-full bg-brand px-2.5 py-1 text-[11px] font-bold text-brand-fg hover:brightness-110">
                              Chọn dùng
                            </button>
                            {canUpload && (
                              <button
                                type="button"
                                disabled={Boolean(replacingKey)}
                                onClick={() => triggerReplace(asset)}
                                className="rounded-full border border-border bg-surface px-2 py-1 text-[10px] font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
                              >
                                {isReplacing ? "Đang thay…" : "Thay tệp"}
                              </button>
                            )}
                            {canDelete && (
                              <button type="button" aria-label={`Xoá ${asset.originalName}`} onClick={() => void handleDelete(asset)} className="grid size-7 place-items-center rounded-full border border-border text-muted hover:border-red-500/40 hover:text-red-400">
                                <TrashIcon width={12} height={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
