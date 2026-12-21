package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.CacheConfig;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.provider.ProviderRegistry;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class TaxonomyService {

    private final ProviderRegistry registry;

    public TaxonomyService(ProviderRegistry registry) {
        this.registry = registry;
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.TAXONOMY_CACHE, key = "'categories:' + #provider")
    public List<Taxonomy> categories(String provider) {
        return registry.get(provider).categories();
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.TAXONOMY_CACHE, key = "'countries:' + #provider")
    public List<Taxonomy> countries(String provider) {
        return registry.get(provider).countries();
    }
}
