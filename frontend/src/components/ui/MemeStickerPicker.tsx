"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock, Crown, Lock, Search, Sparkles, X } from "lucide-react";

import {
  MEME_STICKERS,
  MEME_STICKER_CATEGORIES,
  MemeStickerGraphic,
  getMemeStickerById,
  readRecentStickerIds,
  recordRecentStickerId,
  searchMemeStickers,
  type MemeSticker,
  type MemeStickerCategoryId,
} from "@/lib/meme-stickers";

export interface MemeStickerPickerProps {
  unlocked: boolean;
  onSelect: (stickerId: string) => void;
  onClose?: () => void;
  align?: "left" | "right";
  className?: string;
}

type ActiveRailTab = "all" | "recent" | MemeStickerCategoryId;

const QUICK_REACTION_IDS = [
  "pepe_pray",
  "cat_pop",
  "doge_bonk",
  "anime_nani",
  "cinema_absolute",
  "viet_ao_that_day",
] as const;

const CATEGORY_LABEL_MAP: Record<MemeStickerCategoryId, string> = {
  pepe: "Ếch Pepe",
  cat: "Mèo Meme",
  doge: "Doge & Cheems",
  anime: "Anime Vibe",
  cinema: "VuaPhim & Rạp",
  viet_meme: "Việt Meme",
};

/**
 * Bang chon nhan dan Meme theo phong cach Discord (dark slate):
 * - Thanh tab tren cung + o tim kiem :meme: / tu khoa tieng Viet
 * - Hang phan ung nhanh (Quick Reaction)
 * - Thanh danh muc ben trai + luoi icon mat do cao ben phai
 * - Thanh trang thai duoi day hien xem truoc :ma_nhan_dan: & ten danh muc
 * - Nguoi dung Free van xem truoc duoc bo suu tap kem banner moi nang cap VIP
 */
export function MemeStickerPicker({
  unlocked,
  onSelect,
  onClose,
  align = "right",
  className = "",
}: MemeStickerPickerProps) {
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<ActiveRailTab>("all");
  const [recentIds, setRecentIds] = useState<string[]>(() => readRecentStickerIds());
  const [hoveredSticker, setHoveredSticker] = useState<MemeSticker>(MEME_STICKERS[0]);
  const [lockPulse, setLockPulse] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!onClose) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose?.();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const quickReactions = useMemo(
    () =>
      QUICK_REACTION_IDS.map((id) => getMemeStickerById(id)).filter(
        (item): item is MemeSticker => Boolean(item),
      ),
    [],
  );

  const recentStickers = useMemo(
    () =>
      recentIds
        .map((id) => getMemeStickerById(id))
        .filter((item): item is MemeSticker => Boolean(item)),
    [recentIds],
  );

  const categoryReps = useMemo(
    () =>
      MEME_STICKER_CATEGORIES.map((cat) => ({
        ...cat,
        rep: getMemeStickerById(cat.representativeId) ?? MEME_STICKERS[0],
      })),
    [],
  );

  const isSearching = query.trim().length > 0;

  const filteredStickers = useMemo(() => {
    if (isSearching) {
      return searchMemeStickers(query, activeTab);
    }
    if (activeTab === "recent") {
      return recentStickers;
    }
    if (activeTab === "all") {
      return [...MEME_STICKERS];
    }
    return searchMemeStickers("", activeTab);
  }, [isSearching, query, activeTab, recentStickers]);

  const groupedSections = useMemo(() => {
    if (isSearching || activeTab === "recent") return [];
    const targetCategories =
      activeTab === "all"
        ? MEME_STICKER_CATEGORIES
        : MEME_STICKER_CATEGORIES.filter((cat) => cat.id === activeTab);

    return targetCategories.map((cat) => ({
      category: cat,
      items: MEME_STICKERS.filter((sticker) => sticker.category === cat.id),
    }));
  }, [isSearching, activeTab]);

  const handleSelectSticker = useCallback(
    (sticker: MemeSticker) => {
      setHoveredSticker(sticker);
      if (!unlocked) {
        setLockPulse(true);
        window.setTimeout(() => setLockPulse(false), 600);
        return;
      }
      const updated = recordRecentStickerId(sticker.id);
      setRecentIds(updated);
      onSelect(sticker.id);
    },
    [unlocked, onSelect],
  );

  const handleRailSelect = useCallback((nextTab: ActiveRailTab) => {
    setActiveTab(nextTab);
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
    }
  }, []);

  const alignClass =
    align === "left"
      ? "sm:left-0 sm:right-auto"
      : "sm:right-0 sm:left-auto";

  return (
    <div
      role="dialog"
      aria-label="Kho nhãn dán Meme"
      className={`z-50 flex flex-col overflow-hidden rounded-xl border border-white/12 bg-[#1e2128] text-[#f2f3f5] shadow-[0_20px_56px_rgba(0,0,0,0.72)] max-sm:fixed max-sm:inset-x-3 max-sm:bottom-20 max-sm:w-auto sm:absolute sm:bottom-full sm:mb-2 sm:w-[404px] ${alignClass} ${className}`}
    >
      {/* Thanh tab dau hop thoai theo phong cach Discord */}
      <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-[#181a20] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleRailSelect("all")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition ${
              activeTab !== "recent"
                ? "bg-white/12 text-white"
                : "text-slate-400 hover:bg-white/6 hover:text-slate-200"
            }`}
          >
            <Sparkles className="size-3.5 text-amber-400" />
            <span>Sticker</span>
          </button>
          <button
            type="button"
            onClick={() => handleRailSelect("recent")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              activeTab === "recent"
                ? "bg-white/12 text-white"
                : "text-slate-400 hover:bg-white/6 hover:text-slate-200"
            }`}
          >
            <Clock className="size-3.5" />
            <span>Thường dùng</span>
          </button>
          <span className="hidden rounded-full bg-white/8 px-2 py-0.5 text-[10px] font-semibold text-slate-300 sm:inline-block">
            {MEME_STICKERS.length} meme
          </span>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng nhãn dán"
            className="grid size-7 place-items-center rounded-md text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {/* Thanh tim kiem + hang chon nhanh */}
      <div className="space-y-2 border-b border-white/8 bg-[#1e2128] px-3 py-2.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Tìm meme (:pepe:, mèo, ảo thật đấy...)"
            aria-label="Tìm kiếm nhãn dán meme"
            className="h-8 w-full rounded-md border border-white/10 bg-[#111216] pl-8 pr-7 text-xs text-white placeholder:text-slate-400 focus:border-amber-400/60 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                searchInputRef.current?.focus();
              }}
              aria-label="Xoá từ khoá"
              className="absolute right-1.5 grid size-5 place-items-center rounded text-slate-400 hover:text-white"
            >
              <X className="size-3" />
            </button>
          )}
        </div>

        {/* Hang chon nhanh 6 bieu cam pho bien */}
        <div className="flex items-center justify-between gap-1 rounded-lg bg-[#16181e] px-2 py-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Nhanh
          </span>
          <div className="flex items-center gap-1">
            {quickReactions.map((sticker) => (
              <button
                key={sticker.id}
                type="button"
                onClick={() => handleSelectSticker(sticker)}
                onMouseEnter={() => setHoveredSticker(sticker)}
                onFocus={() => setHoveredSticker(sticker)}
                title={`${sticker.label} (${sticker.code})`}
                className={`relative grid size-8 place-items-center rounded-md transition hover:scale-110 hover:bg-white/10 ${
                  !unlocked ? "opacity-85" : ""
                }`}
              >
                <MemeStickerGraphic sticker={sticker} size={26} />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Dai danh muc dang thuoc tinh (co the bam nhanh tren mobile hoac desktop) */}
      <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-white/6 bg-[#181a20] px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => handleRailSelect("all")}
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
            activeTab === "all"
              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/45"
              : "text-slate-400 hover:bg-white/8 hover:text-slate-200"
          }`}
        >
          Tất cả
        </button>
        {MEME_STICKER_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => handleRailSelect(cat.id)}
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
              activeTab === cat.id
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/45"
                : "text-slate-400 hover:bg-white/8 hover:text-slate-200"
            }`}
          >
            {cat.shortLabel}
          </button>
        ))}
      </div>

      {/* Banner thong bao khoa cho tai khoan Free nhung van cho xem truoc */}
      {!unlocked && (
        <div
          className={`flex items-center justify-between gap-2 border-b border-amber-400/25 bg-gradient-to-r from-amber-500/18 via-rose-500/15 to-violet-600/18 px-3 py-2 text-[11px] transition ${
            lockPulse ? "ring-1 ring-inset ring-amber-300" : ""
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-amber-500/20 text-amber-300">
              <Lock className="size-3.5" />
            </span>
            <p className="leading-snug text-amber-100">
              Đặc quyền <strong>SuperVIP / Moderator</strong> — Nâng cấp VIP để mở khoá 240+ nhãn
              dán Meme!
            </p>
          </div>
          <Link
            href="/ho-so"
            onClick={onClose}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-slate-950 transition hover:bg-amber-300"
          >
            <Crown className="size-3" />
            <span>VIP</span>
          </Link>
        </div>
      )}

      {/* Than chinh: thanh icon danh muc ben trai + luoi sticker mat do cao ben phai */}
      <div className="flex h-[256px] min-h-0">
        {/* Thanh danh muc doc ben trai */}
        <nav
          aria-label="Danh mục nhãn dán"
          className="no-scrollbar flex w-11 shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-white/8 bg-[#14161b] py-2"
        >
          <button
            type="button"
            onClick={() => handleRailSelect("recent")}
            title="Thường được sử dụng"
            aria-label="Thường được sử dụng"
            className={`relative grid size-8 place-items-center rounded-lg transition ${
              activeTab === "recent"
                ? "bg-white/14 text-amber-300"
                : "text-slate-400 hover:bg-white/8 hover:text-white"
            }`}
          >
            <Clock className="size-4" />
          </button>

          <div className="my-0.5 h-px w-5 bg-white/10" />

          {categoryReps.map((cat) => {
            const active = activeTab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleRailSelect(cat.id)}
                title={cat.label}
                aria-label={cat.label}
                className={`relative grid size-8 place-items-center rounded-lg transition ${
                  active
                    ? "bg-white/16 ring-1 ring-amber-400/60"
                    : "opacity-80 hover:bg-white/8 hover:opacity-100"
                }`}
              >
                <MemeStickerGraphic sticker={cat.rep} size={24} />
              </button>
            );
          })}
        </nav>

        {/* Luoi nhan dan */}
        <div ref={gridScrollRef} className="relative flex-1 overflow-y-auto p-2.5">
          {isSearching ? (
            <div>
              <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <span>Kết quả tìm kiếm</span>
                <span>{filteredStickers.length}</span>
              </div>
              {filteredStickers.length === 0 ? (
                <div className="grid h-40 place-items-center text-center text-xs text-slate-400">
                  Không tìm thấy nhãn dán khớp với &ldquo;{query.trim()}&rdquo;.
                </div>
              ) : (
                <StickerGrid
                  stickers={filteredStickers}
                  unlocked={unlocked}
                  onHover={setHoveredSticker}
                  onSelect={handleSelectSticker}
                />
              )}
            </div>
          ) : activeTab === "recent" ? (
            <div>
              <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <span>Thường được sử dụng</span>
                <span>{recentStickers.length}</span>
              </div>
              {recentStickers.length === 0 ? (
                <div className="grid h-40 place-items-center px-4 text-center text-xs leading-relaxed text-slate-400">
                  Chưa có nhãn dán nào dùng gần đây. Bấm chọn một nhãn dán bất kỳ để lưu tại đây.
                </div>
              ) : (
                <StickerGrid
                  stickers={recentStickers}
                  unlocked={unlocked}
                  onHover={setHoveredSticker}
                  onSelect={handleSelectSticker}
                />
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {activeTab === "all" && recentStickers.length > 0 && (
                <section>
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span>▾ Thường được sử dụng</span>
                    <span>{recentStickers.length}</span>
                  </div>
                  <StickerGrid
                    stickers={recentStickers.slice(0, 14)}
                    unlocked={unlocked}
                    onHover={setHoveredSticker}
                    onSelect={handleSelectSticker}
                  />
                </section>
              )}

              {groupedSections.map((section) => (
                <section key={section.category.id}>
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    <span>▾ {section.category.label}</span>
                    <span className="text-[10px] text-slate-400">{section.items.length}</span>
                  </div>
                  <StickerGrid
                    stickers={section.items}
                    unlocked={unlocked}
                    onHover={setHoveredSticker}
                    onSelect={handleSelectSticker}
                  />
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Thanh xem truoc o day bang chon: icon + :ma_sticker: + ten danh muc */}
      <div className="flex items-center justify-between gap-2.5 border-t border-white/8 bg-[#14161b] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <MemeStickerGraphic sticker={hoveredSticker} size={30} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <code className="truncate font-mono text-[11px] font-bold text-amber-300">
                {hoveredSticker.code}
              </code>
            </div>
            <p className="truncate text-[11px] text-slate-300">{hoveredSticker.label}</p>
          </div>
        </div>
        <span className="shrink-0 rounded bg-white/8 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
          {CATEGORY_LABEL_MAP[hoveredSticker.category]}
        </span>
      </div>
    </div>
  );
}

function StickerGrid({
  stickers,
  unlocked,
  onHover,
  onSelect,
}: {
  stickers: readonly MemeSticker[];
  unlocked: boolean;
  onHover: (sticker: MemeSticker) => void;
  onSelect: (sticker: MemeSticker) => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-1 sm:grid-cols-7">
      {stickers.map((sticker) => (
        <button
          key={sticker.id}
          type="button"
          onClick={() => onSelect(sticker)}
          onMouseEnter={() => onHover(sticker)}
          onFocus={() => onHover(sticker)}
          title={
            unlocked
              ? `${sticker.label} (${sticker.code})`
              : `${sticker.label} — Cần SuperVIP hoặc Moderator`
          }
          aria-label={sticker.label}
          className={`group relative grid aspect-square place-items-center rounded-lg p-1 transition hover:z-10 hover:scale-110 hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-amber-400 ${
            !unlocked ? "opacity-80 hover:opacity-100" : ""
          }`}
        >
          <MemeStickerGraphic sticker={sticker} size={38} className="size-full max-h-10 max-w-10" />
          {!unlocked && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-0.5 bottom-0.5 grid size-3.5 place-items-center rounded-full bg-black/80 text-amber-300 opacity-0 transition group-hover:opacity-100"
            >
              <Lock className="size-2.5" />
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
