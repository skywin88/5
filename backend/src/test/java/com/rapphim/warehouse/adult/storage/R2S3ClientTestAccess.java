package com.rapphim.warehouse.adult.storage;

import com.rapphim.warehouse.adult.config.AdultProperties;

import java.net.http.HttpClient;

/**
 * Cau noi test goi ham dung package-private cua R2S3Client voi enforcePublicUrl=false.
 */
public final class R2S3ClientTestAccess {

    private R2S3ClientTestAccess() {}

    public static R2S3Client forMockServer(HttpClient httpClient) {
        return new R2S3Client(AdultProperties.defaults(), null, httpClient, false);
    }
}
