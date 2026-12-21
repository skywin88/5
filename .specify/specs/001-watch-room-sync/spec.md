# Spec 001: Watch Room Sync & `/phim18/xem-chung` Parity

- **Spec ID:** `001-watch-room-sync` | **Status:** `In Progress`
- **Linked from:** `.specify/specs/INDEX.md` (extends, does not supersede `AGENTS.md`)

## 1. Requirements
- **FR-1 (`/phim18/xem-chung` Parity):** Sanh `/phim18/xem-chung` va phong `/phim18/xem-chung/[roomCode]` sao chep bo cuc, cong cu tim video 18+, o nhap ma phong, trinh phat `PlayerStage + VideoPlayer`, khung chat, thanh giong noi WebRTC, danh sach thanh vien/duyet/tu choi, cai dat quyen `controlMode` (`host_only` | `everyone`) y het `/xem-chung`, chi doi nhan/brand sang VuaPhimX & ghe toi da doc tu `AdultSettings.roomsMaxMembers` (mac dinh 5).
- **FR-2 (100% Sync Engine in Adult Rooms):** `AdultWatchRoomService` bo sung `stateVersion`, `stateUpdatedAtMs`, `serverNowMs`, `controlMode`, `anchor` action, heartbeat `ping` dinh ky 4s, tu dong bat buoc kiem tra quyen khi `controlMode=host_only` (403 neu non-host gui lenh `play`/`pause`/`seek`/`rate`/`change_video`), va cho phep non-host tu chinh am luong/fullscreen cuc bo ma khong lam troi phong.
- **FR-3 (Main & Adult Room Edge Cases):**
  - Chinh am luong, tat/bat tieng, fullscreen, phong to/thu nho, xoay ngang tren desktop & mobile KHONG phat `emitSyncAction`.
  - Tren iOS Safari `webkitendfullscreen`: bo qua su kien `pause` tu dong do thoat fullscreen trinh duyet phat ra (~350ms grace window sau `webkitendfullscreen`) de khong dung phong cua ca nhom; sau `canplay`/doi chat luong/phuc hoi tab thi `snapToRoom` ngay ve moc server.
  - SSE `/api/adult/rooms/{roomCode}/events` tu dong reconnect backoff khi dut ket noi, khong `es.close()` vinh vien nhu truoc.
  - Mic WebRTC: tu dong kich hoat lai peer/audio khi member bat/tat mic, cam mic roi mo lai.

## 2. Acceptance Criteria
- [ ] `AdultWatchRoomService` pass unit test cho `stateVersion`, `stateUpdatedAtMs`, `host_only` guard, `anchor`, `ping`.
- [ ] `/phim18/xem-chung` va `/phim18/xem-chung/[roomCode]` dung `VideoPlayer` + `RoomVoiceBar` + `RoomChatPanel` + tu dong ket noi SSE lai.
- [ ] `VideoPlayer.tsx` co iOS `webkitendfullscreen` pause guard va volume/zoom/rate sync test pass.
