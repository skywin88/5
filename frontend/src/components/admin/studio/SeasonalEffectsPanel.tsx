"use client";

import { useCallback } from "react";

import type {
  FallLeafStyle,
  RainEffectStyle,
  RainThunderFrequency,
  SeasonalEffectMode,
  SeasonalFrostLevel,
  SeasonalIntensity,
  SeasonalTargetArea,
  SpringEffectStyle,
  StudioConfig,
  SummerSunLevel,
  ThemeStylingConfig,
} from "../shared/admin-types";

interface SeasonalEffectsPanelProps {
  config: StudioConfig;
  canEditStudio: boolean;
  onChangeConfig: (next: StudioConfig) => void;
}

/**
 * Bang dieu khien rieng cho Hieu ung 4 mua (Xuan / Ha / Thu / Dong / Mua / Anh trang).
 */
export function SeasonalEffectsPanel({
  config,
  canEditStudio,
  onChangeConfig,
}: SeasonalEffectsPanelProps) {
  const patchTheme = useCallback(
    (patch: Partial<ThemeStylingConfig>) => {
      onChangeConfig({ ...config, theme: { ...config.theme, ...patch } });
    },
    [config, onChangeConfig],
  );

  return (
    <div className="space-y-5 text-xs">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div>
          <h3 className="text-sm font-bold text-fg">
            Hiệu ứng không khí 4 mùa (Xuân / Hạ / Thu / Đông / Mưa / Ánh trăng)
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">
            Tự tắt trong trang Admin, khi xem phim (/xem-phim) và khi bật toàn màn hình. Hỗ trợ nước bám chảy trên thẻ phim, nắng rọi, đêm ánh trăng phủ tối, đóng đá và lá đọng.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-muted">Chủ đề theo mùa đang bật</span>
            <select
              disabled={!canEditStudio}
              value={config.theme.seasonalEffect ?? "off"}
              onChange={(e) =>
                patchTheme({ seasonalEffect: e.target.value as SeasonalEffectMode })
              }
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="off">Tắt hiệu ứng</option>
              <option value="auto">Tự động theo tháng hiện tại</option>
              <option value="spring">Mùa Xuân — Hoa anh đào rơi</option>
              <option value="summer">Mùa Hạ — Đom đóm &amp; tia nắng chiếu chói</option>
              <option value="fall">Mùa Thu — Lá phong &amp; lá đọng thanh mục</option>
              <option value="winter">Mùa Đông — Tuyết tinh thể &amp; đóng đá</option>
              <option value="rain">Trời Mưa — Hạt mưa, gợn sóng &amp; nước bám thẻ</option>
              <option value="moonlight">Đêm Ánh Trăng — Trời tối, tia trăng &amp; tiếng lá rơi</option>
            </select>
          </label>

          <label className="block">
            <span className="text-muted">Mật độ hạt chung</span>
            <select
              disabled={!canEditStudio}
              value={config.theme.seasonalIntensity ?? "medium"}
              onChange={(e) =>
                patchTheme({ seasonalIntensity: e.target.value as SeasonalIntensity })
              }
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="low">Nhẹ (tối ưu pin điện thoại &amp; TV)</option>
              <option value="medium">Vừa phải (Khuyên dùng)</option>
              <option value="high">Nhiều (Rực rỡ hơn)</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {/* Tuy chinh rieng Mua Dong */}
          <div
            className={`space-y-2.5 rounded-xl border p-3.5 ${
              config.theme.seasonalEffect === "winter"
                ? "border-sky-400/60 bg-sky-500/5"
                : "border-border bg-canvas/55"
            }`}
          >
            <p className="font-bold text-fg">Mùa Đông — Tuyết &amp; Đóng đá</p>
            <label className="block">
              <span className="text-muted">Đóng đá thẻ phim</span>
              <select
                disabled={!canEditStudio}
                value={
                  config.theme.winterCardFrost ??
                  (config.theme.winterFrostBorder === false ? "off" : "medium")
                }
                onChange={(e) => {
                  const nextCard = e.target.value as SeasonalFrostLevel;
                  const curSection = config.theme.winterSectionFrost ?? "off";
                  const curPanel = config.theme.winterPanelFrost ?? "medium";
                  patchTheme({
                    winterCardFrost: nextCard,
                    winterFrostBorder:
                      nextCard !== "off" || curSection !== "off" || curPanel !== "off",
                  });
                }}
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="off">Tắt đóng đá thẻ</option>
                <option value="light">Nhẹ — Viền sương lạnh</option>
                <option value="medium">Vừa — Rạn băng tinh thể góc</option>
                <option value="heavy">Dày — Đóng băng toàn khung &amp; tinh thể</option>
              </select>
            </label>
            <label className="block">
              <span className="text-muted">Đóng đá thanh mục lớn (Top Trending...)</span>
              <select
                disabled={!canEditStudio}
                value={config.theme.winterSectionFrost ?? "off"}
                onChange={(e) => {
                  const nextSection = e.target.value as SeasonalFrostLevel;
                  const curCard = config.theme.winterCardFrost ?? "medium";
                  const curPanel = config.theme.winterPanelFrost ?? "medium";
                  patchTheme({
                    winterSectionFrost: nextSection,
                    winterFrostBorder:
                      curCard !== "off" || nextSection !== "off" || curPanel !== "off",
                  });
                }}
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="off">Tắt đóng đá thanh mục</option>
                <option value="light">Nhẹ — Viền băng mỏng</option>
                <option value="medium">Vừa — Sương giá &amp; tinh thể góc</option>
                <option value="heavy">Dày — Đóng băng rạn nứt dày</option>
              </select>
            </label>
            <label className="block">
              <span className="text-muted">Đóng băng bảng tập, máy chủ, chat &amp; tìm kiếm</span>
              <select
                disabled={!canEditStudio}
                value={
                  config.theme.winterPanelFrost ??
                  config.theme.winterCardFrost ??
                  (config.theme.winterFrostBorder === false ? "off" : "medium")
                }
                onChange={(e) => {
                  const nextPanel = e.target.value as SeasonalFrostLevel;
                  const curCard = config.theme.winterCardFrost ?? "medium";
                  const curSection = config.theme.winterSectionFrost ?? "off";
                  patchTheme({
                    winterPanelFrost: nextPanel,
                    winterFrostBorder:
                      curCard !== "off" || curSection !== "off" || nextPanel !== "off",
                  });
                }}
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="off">Tắt đóng băng khung chức năng</option>
                <option value="light">Nhẹ — Viền lạnh &amp; rạn băng mờ</option>
                <option value="medium">Vừa — Rạn băng tinh thể các góc</option>
                <option value="heavy">Dày — Đóng băng rạn nứt đậm</option>
              </select>
            </label>
          </div>

          {/* Tuy chinh rieng Troi Mua */}
          <div
            className={`space-y-2.5 rounded-xl border p-3.5 ${
              config.theme.seasonalEffect === "rain"
                ? "border-cyan-400/60 bg-cyan-500/5"
                : "border-border bg-canvas/55"
            }`}
          >
            <p className="font-bold text-fg">Trời Mưa — Hạt mưa &amp; Nước chảy thẻ</p>
            <label className="block">
              <span className="text-muted">Kiểu mưa &amp; sức gió</span>
              <select
                disabled={!canEditStudio}
                value={config.theme.rainStyle ?? "steady"}
                onChange={(e) => patchTheme({ rainStyle: e.target.value as RainEffectStyle })}
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="drizzle">Mưa phùn nhẹ (hạt mảnh, dịu mắt)</option>
                <option value="steady">Mưa rào vừa (gợn sóng &amp; tia nước)</option>
                <option value="downpour">Mưa nặng hạt gió xiên (dày &amp; nhanh)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-muted">Nước bám &amp; chảy xuống trên thẻ phim</span>
              <select
                disabled={!canEditStudio}
                value={config.theme.rainCardDrip ?? "medium"}
                onChange={(e) =>
                  patchTheme({ rainCardDrip: e.target.value as SeasonalFrostLevel })
                }
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="off">Tắt nước bám trên thẻ</option>
                <option value="light">Nhẹ — Sương ẩm &amp; ít giọt trôi</option>
                <option value="medium">Vừa — Giọt nước bám &amp; chảy từ từ</option>
                <option value="heavy">Nhiều — Đọng nước rõ &amp; nhiều vệt chảy</option>
              </select>
            </label>
            <label className="flex items-start gap-2 pt-1 text-fg">
              <input
                type="checkbox"
                disabled={!canEditStudio}
                checked={config.theme.rainThunderEnabled ?? true}
                onChange={(e) => patchTheme({ rainThunderEnabled: e.target.checked })}
                className="mt-0.5"
              />
              <span>Sấm chớp khi trời mưa (kèm tiếng sấm khi bật âm thanh)</span>
            </label>
            {(config.theme.rainThunderEnabled ?? true) && (
              <label className="block">
                <span className="text-muted">Tần suất tia sét</span>
                <select
                  disabled={!canEditStudio}
                  value={config.theme.rainThunderFrequency ?? "medium"}
                  onChange={(e) =>
                    patchTheme({ rainThunderFrequency: e.target.value as RainThunderFrequency })
                  }
                  className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
                >
                  <option value="rare">Thưa — Khoảng 22s / tia chớp</option>
                  <option value="medium">Vừa — Khoảng 13s / tia chớp</option>
                  <option value="frequent">Dày — Khoảng 6s / tia chớp</option>
                </select>
              </label>
            )}
          </div>

          {/* Tuy chinh rieng Mua Ha */}
          <div
            className={`space-y-2.5 rounded-xl border p-3.5 ${
              config.theme.seasonalEffect === "summer"
                ? "border-amber-400/60 bg-amber-500/5"
                : "border-border bg-canvas/55"
            }`}
          >
            <p className="font-bold text-fg">Mùa Hạ — Tia nắng rọi &amp; Đom đóm</p>
            <label className="block">
              <span className="text-muted">Cường độ tia nắng chiếu xuống</span>
              <select
                disabled={!canEditStudio}
                value={config.theme.summerSunIntensity ?? "warm"}
                onChange={(e) =>
                  patchTheme({ summerSunIntensity: e.target.value as SummerSunLevel })
                }
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="off">Tắt tia nắng (chỉ giữ đom đóm)</option>
                <option value="soft">Dịu nhẹ — Ánh nắng mai</option>
                <option value="warm">Nắng ấm — Chiếu rọi vùng thẻ</option>
                <option value="bright">Nắng chói — Tia rọi rực rỡ tương phản cao</option>
              </select>
            </label>
            <p className="text-[11px] text-muted">
              Đã tắt hiệu ứng rọi sáng theo con trỏ chuột để tối ưu 60fps trên mọi thiết bị.
            </p>
          </div>

          {/* Tuy chinh rieng Mua Thu */}
          <div
            className={`space-y-2.5 rounded-xl border p-3.5 ${
              config.theme.seasonalEffect === "fall"
                ? "border-orange-400/60 bg-orange-500/5"
                : "border-border bg-canvas/55"
            }`}
          >
            <p className="font-bold text-fg">Mùa Thu — Lá phong &amp; Lá đọng</p>
            <label className="block">
              <span className="text-muted">Sắc thái lá phong rơi</span>
              <select
                disabled={!canEditStudio}
                value={config.theme.fallLeafStyle ?? "maple_mix"}
                onChange={(e) => patchTheme({ fallLeafStyle: e.target.value as FallLeafStyle })}
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="maple_mix">Đa sắc thu (vàng, cam, đỏ thắm)</option>
                <option value="golden">Nắng vàng thu (hổ phách rực)</option>
                <option value="crimson">Lá phong đỏ thắm (lãng mạn)</option>
              </select>
            </label>
            <label className="flex items-start gap-2 pt-1 text-fg">
              <input
                type="checkbox"
                disabled={!canEditStudio}
                checked={config.theme.fallLeafAccumulation ?? true}
                onChange={(e) => patchTheme({ fallLeafAccumulation: e.target.checked })}
                className="mt-0.5"
              />
              <span>Lá đọng lại trên thanh mục lớn (Top Trending, Danh mục...)</span>
            </label>
          </div>

          {/* Tuy chinh rieng Mua Xuan */}
          <div
            className={`space-y-2.5 rounded-xl border p-3.5 ${
              config.theme.seasonalEffect === "spring"
                ? "border-pink-400/60 bg-pink-500/5"
                : "border-border bg-canvas/55"
            }`}
          >
            <p className="font-bold text-fg">Mùa Xuân — Hoa anh đào</p>
            <label className="block">
              <span className="text-muted">Kiểu hiển thị hoa anh đào</span>
              <select
                disabled={!canEditStudio}
                value={config.theme.springStyle ?? "blossom_mix"}
                onChange={(e) => patchTheme({ springStyle: e.target.value as SpringEffectStyle })}
                className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg"
              >
                <option value="blossom_mix">Bông hoa 5 cánh xen cánh đơn</option>
                <option value="petals_only">Chỉ cánh hoa có khía bay nhẹ nhàng</option>
                <option value="full_blooms">Nhiều bông anh đào nở rộ rực rỡ</option>
              </select>
            </label>
          </div>

          {/* Tuy chinh rieng Dem Anh Trang */}
          <div
            className={`space-y-2.5 rounded-xl border p-3.5 ${
              config.theme.seasonalEffect === "moonlight"
                ? "border-indigo-400/65 bg-indigo-500/5"
                : "border-border bg-canvas/55"
            }`}
          >
            <p className="font-bold text-fg">Đêm Ánh Trăng — Trời tối &amp; Tia trăng</p>
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">Độ tối phủ toàn màn hình</span>
                <span className="font-mono font-semibold text-fg">
                  {config.theme.moonlightDarkness ?? 35}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                disabled={!canEditStudio}
                value={config.theme.moonlightDarkness ?? 35}
                onChange={(e) => patchTheme({ moonlightDarkness: Number(e.target.value) })}
                className="w-full accent-indigo-400"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">Độ tối áp lên thẻ phim</span>
                <span className="font-mono font-semibold text-fg">
                  {config.theme.moonlightCardDim ?? 15}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                disabled={!canEditStudio}
                value={config.theme.moonlightCardDim ?? 15}
                onChange={(e) => patchTheme({ moonlightCardDim: Number(e.target.value) })}
                className="w-full accent-indigo-400"
              />
              <span className="block text-[11px] text-muted">
                Để thấp hơn độ tối màn hình nếu muốn hạn chế làm tối poster thẻ phim.
              </span>
            </label>
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">Cường độ tia ánh trăng chiếu qua</span>
                <span className="font-mono font-semibold text-fg">
                  {config.theme.moonlightBrightness ?? 65}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={!canEditStudio}
                value={config.theme.moonlightBrightness ?? 65}
                onChange={(e) => patchTheme({ moonlightBrightness: Number(e.target.value) })}
                className="w-full accent-sky-300"
              />
            </label>
          </div>

          {/* Tuy chinh nut an/hien va pham vi ap dung hieu ung */}
          <div className="space-y-3 rounded-xl border border-border bg-canvas/55 p-3.5 md:col-span-2 xl:col-span-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-muted">Tên nút ẩn hiệu ứng (góc dưới trái)</span>
                <input
                  type="text"
                  maxLength={40}
                  disabled={!canEditStudio}
                  placeholder="Mặc định: Ẩn hiệu ứng"
                  value={config.theme.seasonalHideLabel ?? ""}
                  onChange={(e) => patchTheme({ seasonalHideLabel: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-1.5 text-fg"
                />
              </label>
              <label className="block">
                <span className="text-muted">Tên nút bật lại khi đang ẩn</span>
                <input
                  type="text"
                  maxLength={40}
                  disabled={!canEditStudio}
                  placeholder="Mặc định: tên mùa đang bật"
                  value={config.theme.seasonalShowLabel ?? ""}
                  onChange={(e) => patchTheme({ seasonalShowLabel: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-1.5 text-fg"
                />
              </label>
            </div>
            <div className="space-y-2.5 rounded-xl border border-border bg-surface/80 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-fg">
                  <input
                    type="checkbox"
                    disabled={!canEditStudio}
                    checked={config.theme.seasonalSoundEnabled ?? true}
                    onChange={(e) => patchTheme({ seasonalSoundEnabled: e.target.checked })}
                  />
                  <span>Bật âm thanh nền &amp; tương tác theo mùa (mặc định)</span>
                </label>
                <span className="text-[11px] text-muted">
                  Tự tắt khi người xem ấn Ẩn hiệu ứng hoặc đang phát phim/Audio
                </span>
              </div>
              {(config.theme.seasonalSoundEnabled ?? true) && (
                <label className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-muted">Âm lượng mặc định:</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!canEditStudio}
                    value={config.theme.seasonalSoundVolume ?? 65}
                    onChange={(e) =>
                      patchTheme({ seasonalSoundVolume: Number(e.target.value) })
                    }
                    className="w-40 accent-amber-400 sm:w-52"
                  />
                  <span className="font-mono font-semibold text-fg">
                    {config.theme.seasonalSoundVolume ?? 65}%
                  </span>
                </label>
              )}
            </div>
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted">
                Áp dụng hiệu ứng lên các trang / mục
              </p>
              <div className="flex flex-wrap gap-3">
                {(
                  [
                    { id: "home", label: "Trang chủ & Kho phim" },
                    { id: "search", label: "Tìm kiếm" },
                    { id: "tv", label: "Truyền hình" },
                    { id: "audio", label: "Audio" },
                    { id: "watch_room", label: "Xem chung" },
                  ] as Array<{ id: SeasonalTargetArea; label: string }>
                ).map((area) => {
                  const targets = config.theme.seasonalTargets ?? [
                    "home",
                    "search",
                    "tv",
                    "audio",
                    "watch_room",
                  ];
                  const checked = targets.includes(area.id);
                  return (
                    <label
                      key={area.id}
                      className="inline-flex items-center gap-1.5 text-xs text-fg"
                    >
                      <input
                        type="checkbox"
                        disabled={!canEditStudio}
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...targets, area.id]))
                            : targets.filter((item) => item !== area.id);
                          patchTheme({ seasonalTargets: next });
                        }}
                      />
                      <span>{area.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
