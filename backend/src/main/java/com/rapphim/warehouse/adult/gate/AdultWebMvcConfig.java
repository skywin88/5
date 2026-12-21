package com.rapphim.warehouse.adult.gate;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Dang ky {@link AdultGateInterceptor} bao ve toan bo {@code /api/v1/adult/**},
 * loai tru cau hinh cong khai, cong xac nhan tuoi, lien he va yeu cau go noi dung.
 */
@Configuration
public class AdultWebMvcConfig implements WebMvcConfigurer {

    private final AdultGateInterceptor adultGateInterceptor;

    public AdultWebMvcConfig(AdultGateInterceptor adultGateInterceptor) {
        this.adultGateInterceptor = adultGateInterceptor;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(adultGateInterceptor)
                .addPathPatterns("/api/v1/adult/**")
                .excludePathPatterns(
                        "/api/v1/adult/public-config",
                        "/api/v1/adult/gate/**",
                        "/api/v1/adult/contact",
                        "/api/v1/adult/takedown-requests",
                        "/api/v1/adult/stream/**"
                );
    }
}
