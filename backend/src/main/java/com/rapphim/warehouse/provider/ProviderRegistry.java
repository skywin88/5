package com.rapphim.warehouse.provider;

import com.rapphim.warehouse.dto.ProviderType;
import com.rapphim.warehouse.service.CustomSourceService;
import com.rapphim.warehouse.service.ShortDramaService;
import com.rapphim.warehouse.service.admin.CmsMoviesService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * Tra ve cai dat {@link MovieProvider} tuong ung voi nguon duoc yeu cau.
 */
@Component
public class ProviderRegistry {

    private final Map<ProviderType, MovieProvider> providers = new EnumMap<>(ProviderType.class);

    /**
     * Nguon do nguoi dung them, nap luc chay.
     *
     * <p>Dat {@code @Lazy} vi hai ben tro toi nhau: dich vu nguon tu them dung cach doc
     * cua KKPhim, con registry lai phai hoi no de biet co nhung ma nao.</p>
     */
    private final CustomSourceService customSources;
    private final ObjectProvider<CmsMoviesService> cmsMoviesProvider;
    private final ObjectProvider<ShortDramaService> shortDramaProvider;

    public ProviderRegistry(List<MovieProvider> discovered, @Lazy CustomSourceService customSources) {
        this(discovered, customSources, null, null);
    }

    public ProviderRegistry(List<MovieProvider> discovered,
                            @Lazy CustomSourceService customSources,
                            ObjectProvider<CmsMoviesService> cmsMoviesProvider) {
        this(discovered, customSources, cmsMoviesProvider, null);
    }

    @Autowired
    public ProviderRegistry(List<MovieProvider> discovered,
                            @Lazy CustomSourceService customSources,
                            ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                            ObjectProvider<ShortDramaService> shortDramaProvider) {
        discovered.forEach(provider -> providers.put(provider.type(), provider));
        this.customSources = customSources;
        this.cmsMoviesProvider = cmsMoviesProvider;
        this.shortDramaProvider = shortDramaProvider;
    }

    /**
     * Tra ve cai dat theo ma tren URL.
     *
     * <p>Tim trong cac nguon dung san truoc, roi moi den nguon nguoi dung tu them.
     * Ma rong nghia la lay nguon mac dinh.</p>
     */
    public MovieProvider get(String code) {
        if (code == null || code.isBlank()) {
            return get(ProviderType.KKPHIM);
        }

        String wanted = code.trim().toLowerCase();
        if (CmsMoviesService.PROVIDER_CODE.equals(wanted) && cmsMoviesProvider != null) {
            CmsMoviesService cms = cmsMoviesProvider.getIfAvailable();
            if (cms != null) {
                return cms.asMovieProvider();
            }
        }
        if (ShortDramaService.BUILT_IN_SOURCE.equals(wanted)) {
            return resolveShortDramaProvider();
        }
        for (ProviderType type : ProviderType.values()) {
            if (type.code().equals(wanted)) {
                return get(type);
            }
        }

        MovieProvider custom = customSources.activeProviders().get(wanted);
        if (custom == null) {
            throw new IllegalArgumentException(
                    "Máy chủ '" + code + "' không hợp lệ.");
        }
        return custom;
    }

    /**
     * @param type nguon can dung, {@code null} se lay nguon mac dinh (KKPhim)
     * @throws IllegalArgumentException neu nguon chua duoc cai dat
     */
    public MovieProvider get(ProviderType type) {
        ProviderType resolved = type == null ? ProviderType.KKPHIM : type;
        if (resolved == ProviderType.PHIMNGAN) {
            return resolveShortDramaProvider();
        }
        MovieProvider provider = providers.get(resolved);
        if (provider == null) {
            throw new IllegalArgumentException("Chưa hỗ trợ máy chủ '" + resolved.code() + "'.");
        }
        return provider;
    }

    private MovieProvider resolveShortDramaProvider() {
        ShortDramaService sds = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
        return sds != null ? sds.asMovieProvider() : ShortDramaService.emptyOfflineMovieProvider();
    }

    /** Danh sach ma cac nguon cong khai dang hoat dong. */
    public List<String> availableCodes() {
        List<String> codes = new ArrayList<>(
                providers.keySet().stream()
                        .map(ProviderType::code)
                        .sorted()
                        .toList());
        if (cmsMoviesProvider != null && cmsMoviesProvider.getIfAvailable() != null
                && !codes.contains(CmsMoviesService.PROVIDER_CODE)) {
            codes.add(CmsMoviesService.PROVIDER_CODE);
        }
        if (shortDramaProvider != null && shortDramaProvider.getIfAvailable() != null
                && !codes.contains(ShortDramaService.BUILT_IN_SOURCE)) {
            codes.add(ShortDramaService.BUILT_IN_SOURCE);
        }
        codes.addAll(customSources.activeProviders().keySet().stream().sorted().toList());
        Collections.sort(codes);
        return List.copyOf(codes);
    }
}
