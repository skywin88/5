"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { detectDeviceKind, useSpatialNav, type DeviceKind } from "@/lib/use-spatial-nav";

/** Gan thuoc tinh html[data-device] va kich hoat dieu huong D-pad cho Smart TV. */
export function TvDeviceBoot() {
  const router = useRouter();
  const [device, setDevice] = useState<DeviceKind>("desktop");

  useEffect(() => {
    const syncDevice = () => {
      const params = new URLSearchParams(window.location.search);
      const forced = params.get("device")?.trim().toLowerCase();
      const detected =
        forced === "tv" || forced === "mobile" || forced === "tablet" || forced === "desktop"
          ? (forced as DeviceKind)
          : detectDeviceKind(
              navigator.userAgent || "",
              window.innerWidth,
              window.matchMedia("(pointer: coarse)").matches,
            );
      document.documentElement.dataset.device = detected;
      setDevice(detected);
    };

    syncDevice();
    window.addEventListener("resize", syncDevice);
    return () => window.removeEventListener("resize", syncDevice);
  }, []);

  const handleBack = useCallback(() => {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push("/phimhay");
    }
  }, [router]);

  useSpatialNav({
    enabled: device === "tv",
    onBack: handleBack,
  });

  return null;
}
