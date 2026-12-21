"use client";

import type { SeasonalEffectMode } from "@/lib/studio-types";

export type ActiveSeason = Exclude<SeasonalEffectMode, "off" | "auto">;

export interface SeasonalParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  angle: number;
  spin: number;
  swayPhase: number;
  swayAmp: number;
  flutterPhase: number;
  flutterSpeed: number;
  variant: number;
  depth: number;
  trailLen: number;
}

export interface RainSplash {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  radius: number;
  alpha: number;
}

export interface LightningSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  branchDepth: number;
}

export interface LightningStrike {
  segments: LightningSegment[];
  originX: number;
  ageMs: number;
  durationMs: number;
}

export interface SeasonSpriteBank {
  winter: HTMLCanvasElement[];
  spring: HTMLCanvasElement[];
  fall: HTMLCanvasElement[];
}

function makeSpriteCanvas(sizePx: number, dpr: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const canvas = document.createElement("canvas");
  const px = Math.max(24, Math.round(sizePx * dpr));
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, px / 2, px / 2);
  }
  return [canvas, ctx];
}

function drawDendriticSnowflake(ctx: CanvasRenderingContext2D, r: number, twelveArms: boolean) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const drawArm = (armRadius: number, width: number, withBranches: boolean) => {
    ctx.strokeStyle = "rgba(186, 230, 253, 0.55)";
    ctx.lineWidth = width + 1.1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -armRadius);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -armRadius);
    if (withBranches) {
      const b1 = armRadius * 0.42;
      const b1Len = armRadius * 0.34;
      ctx.moveTo(0, -b1);
      ctx.lineTo(-b1Len * 0.72, -b1 - b1Len * 0.68);
      ctx.moveTo(0, -b1);
      ctx.lineTo(b1Len * 0.72, -b1 - b1Len * 0.68);

      const b2 = armRadius * 0.72;
      const b2Len = armRadius * 0.24;
      ctx.moveTo(0, -b2);
      ctx.lineTo(-b2Len * 0.72, -b2 - b2Len * 0.68);
      ctx.moveTo(0, -b2);
      ctx.lineTo(b2Len * 0.72, -b2 - b2Len * 0.68);
    }
    ctx.stroke();

    // Tinh the dau canh
    ctx.fillStyle = "rgba(240, 249, 255, 0.95)";
    ctx.beginPath();
    ctx.arc(0, -armRadius, width * 0.9, 0, Math.PI * 2);
    ctx.fill();
  };

  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    drawArm(r, Math.max(1.0, r * 0.085), true);
    ctx.restore();
  }

  if (twelveArms) {
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate(((i + 0.5) * Math.PI) / 3);
      drawArm(r * 0.62, Math.max(0.85, r * 0.065), false);
      ctx.restore();
    }
  }

  // Nhan luc giac o giua
  ctx.strokeStyle = "rgba(224, 242, 254, 0.9)";
  ctx.lineWidth = Math.max(0.9, r * 0.07);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const hr = r * 0.24;
    if (i === 0) ctx.moveTo(Math.cos(a) * hr, Math.sin(a) * hr);
    else ctx.lineTo(Math.cos(a) * hr, Math.sin(a) * hr);
  }
  ctx.closePath();
  ctx.stroke();
}

function drawHexPlateSnowflake(ctx: CanvasRenderingContext2D, r: number) {
  ctx.fillStyle = "rgba(224, 242, 254, 0.25)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
  ctx.lineWidth = Math.max(1.0, r * 0.08);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    if (i === 0) ctx.moveTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
    else ctx.lineTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r * 0.95);
    ctx.moveTo(-r * 0.16, -r * 0.76);
    ctx.lineTo(0, -r * 0.9);
    ctx.lineTo(r * 0.16, -r * 0.76);
    ctx.stroke();
    ctx.restore();
  }
}

function drawSoftSnowBokeh(ctx: CanvasRenderingContext2D, r: number) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, "rgba(255, 255, 255, 0.92)");
  g.addColorStop(0.45, "rgba(224, 242, 254, 0.55)");
  g.addColorStop(1, "rgba(186, 230, 253, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
}

function traceSakuraPetal(ctx: CanvasRenderingContext2D, length: number, width: number) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-width * 0.92, -length * 0.34, -width * 1.05, -length * 0.84, -width * 0.3, -length);
  ctx.lineTo(0, -length * 0.81);
  ctx.lineTo(width * 0.3, -length);
  ctx.bezierCurveTo(width * 1.05, -length * 0.84, width * 0.92, -length * 0.34, 0, 0);
  ctx.closePath();
}

function drawSakuraBlossom(ctx: CanvasRenderingContext2D, r: number, outerColor: string, innerColor: string) {
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 5);
    traceSakuraPetal(ctx, r, r * 0.48);
    const grad = ctx.createLinearGradient(0, 0, 0, -r);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.55, outerColor);
    grad.addColorStop(1, "#fff5f8");
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "rgba(244, 114, 182, 0.45)";
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Gan hoa manh
    ctx.strokeStyle = "rgba(219, 39, 119, 0.25)";
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.14);
    ctx.lineTo(-r * 0.1, -r * 0.62);
    ctx.moveTo(0, -r * 0.14);
    ctx.lineTo(r * 0.1, -r * 0.62);
    ctx.stroke();
    ctx.restore();
  }

  // Nhu va bao phan vang o tam
  ctx.fillStyle = "rgba(190, 24, 93, 0.65)";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const sr = r * 0.26;
    ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * sr, Math.sin(a) * sr);
    ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(Math.cos(a) * sr, Math.sin(a) * sr, 1.15, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSingleSakuraPetal(ctx: CanvasRenderingContext2D, r: number, tipColor: string, baseColor: string) {
  ctx.save();
  ctx.translate(0, r * 0.55);
  traceSakuraPetal(ctx, r * 1.4, r * 0.76);
  const grad = ctx.createLinearGradient(0, 0, 0, -r * 1.4);
  grad.addColorStop(0, baseColor);
  grad.addColorStop(0.6, tipColor);
  grad.addColorStop(1, "#fff1f5");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = "rgba(244, 114, 182, 0.55)";
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.strokeStyle = "rgba(219, 39, 119, 0.28)";
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.1);
  ctx.lineTo(-r * 0.12, -r * 0.92);
  ctx.moveTo(0, -r * 0.1);
  ctx.lineTo(r * 0.12, -r * 0.92);
  ctx.stroke();
  ctx.restore();
}

function drawMapleLeaf(
  ctx: CanvasRenderingContext2D,
  r: number,
  lightHex: string,
  darkHex: string,
  veinColor: string,
) {
  const s = r / 24;
  ctx.save();
  ctx.scale(s, s);

  // Hinh la phong 5 thuy rang cua co cuong la
  ctx.beginPath();
  ctx.moveTo(0, -23);
  ctx.lineTo(3.4, -14.5);
  ctx.lineTo(6.8, -16.8);
  ctx.lineTo(6.0, -7.8);
  ctx.lineTo(14.5, -13.5);
  ctx.lineTo(13.6, -7.8);
  ctx.lineTo(22.0, -5.5);
  ctx.lineTo(15.2, -1.2);
  ctx.lineTo(18.0, 4.2);
  ctx.lineTo(8.2, 4.0);
  ctx.lineTo(12.2, 11.2);
  ctx.lineTo(4.0, 9.2);
  ctx.lineTo(1.2, 13.5);
  ctx.lineTo(1.4, 21.5);
  ctx.lineTo(-1.1, 21.5);
  ctx.lineTo(-1.2, 13.5);
  ctx.lineTo(-4.0, 9.2);
  ctx.lineTo(-12.2, 11.2);
  ctx.lineTo(-8.2, 4.0);
  ctx.lineTo(-18.0, 4.2);
  ctx.lineTo(-15.2, -1.2);
  ctx.lineTo(-22.0, -5.5);
  ctx.lineTo(-13.6, -7.8);
  ctx.lineTo(-14.5, -13.5);
  ctx.lineTo(-6.0, -7.8);
  ctx.lineTo(-6.8, -16.8);
  ctx.lineTo(-3.4, -14.5);
  ctx.closePath();

  const grad = ctx.createLinearGradient(-14, -20, 14, 14);
  grad.addColorStop(0, lightHex);
  grad.addColorStop(1, darkHex);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 247, 237, 0.35)";
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Gan la ro net toa ra 5 thuy
  ctx.strokeStyle = veinColor;
  ctx.lineWidth = 1.05;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 12);
  ctx.lineTo(0, -19.5);
  ctx.moveTo(0, 7);
  ctx.lineTo(18, -4.5);
  ctx.moveTo(0, 7);
  ctx.lineTo(-18, -4.5);
  ctx.moveTo(0, 9.5);
  ctx.lineTo(10, 9.8);
  ctx.moveTo(0, 9.5);
  ctx.lineTo(-10, 9.8);
  ctx.stroke();

  ctx.restore();
}

export function buildSeasonSprites(dpr: number): SeasonSpriteBank {
  const create = (size: number, painter: (ctx: CanvasRenderingContext2D) => void) => {
    const [c, ctx] = makeSpriteCanvas(size, dpr);
    if (ctx) painter(ctx);
    return c;
  };

  return {
    winter: [
      create(46, (ctx) => drawDendriticSnowflake(ctx, 19, false)),
      create(46, (ctx) => drawDendriticSnowflake(ctx, 19, true)),
      create(44, (ctx) => drawHexPlateSnowflake(ctx, 18)),
      create(36, (ctx) => drawSoftSnowBokeh(ctx, 15)),
    ],
    spring: [
      create(48, (ctx) => drawSakuraBlossom(ctx, 19, "#fbcfe8", "#f472b6")),
      create(48, (ctx) => drawSakuraBlossom(ctx, 18, "#ffe4e6", "#fb7185")),
      create(40, (ctx) => drawSingleSakuraPetal(ctx, 11, "#f9a8d4", "#ec4899")),
      create(40, (ctx) => drawSingleSakuraPetal(ctx, 11, "#fecdd3", "#f472b6")),
    ],
    fall: [
      create(54, (ctx) => drawMapleLeaf(ctx, 22, "#fbbf24", "#d97706", "rgba(120, 53, 15, 0.72)")),
      create(54, (ctx) => drawMapleLeaf(ctx, 22, "#fb923c", "#c2410c", "rgba(124, 45, 18, 0.74)")),
      create(54, (ctx) => drawMapleLeaf(ctx, 22, "#f87171", "#b91c1c", "rgba(127, 29, 29, 0.76)")),
      create(54, (ctx) => drawMapleLeaf(ctx, 21, "#f59e0b", "#9a3412", "rgba(92, 35, 14, 0.72)")),
    ],
  };
}

export function drawFirefly(ctx: CanvasRenderingContext2D, p: SeasonalParticle, nowMs: number) {
  const rawWave = 0.5 + 0.5 * Math.sin(p.swayPhase * 2.1 + nowMs * 0.0022);
  const glow = 0.3 + 0.7 * rawWave * rawWave;
  const heading = Math.atan2(p.vy, p.vx) + Math.PI / 2;
  const scale = Math.max(0.75, p.size / 4.2);

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(heading);
  ctx.scale(scale, scale);

  // Vong sang sinh hoc tap trung o phan duoi bung (khong bi loe mo to)
  const haloR = 11.5 * (0.78 + glow * 0.42);
  const grad = ctx.createRadialGradient(0, 4.2, 0.5, 0, 4.2, haloR);
  grad.addColorStop(0, `rgba(236, 252, 203, ${(0.85 * glow).toFixed(2)})`);
  grad.addColorStop(0.32, `rgba(190, 242, 100, ${(0.42 * glow).toFixed(2)})`);
  grad.addColorStop(0.68, `rgba(250, 204, 21, ${(0.16 * glow).toFixed(2)})`);
  grad.addColorStop(1, "rgba(250, 204, 21, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 4.2, haloR, 0, Math.PI * 2);
  ctx.fill();

  // Hai canh trong mo xoe nhe hai ben than
  ctx.fillStyle = "rgba(254, 249, 195, 0.46)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 0.45;
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * 0.9, -0.5);
    ctx.rotate(dir * (0.42 + Math.sin(nowMs * 0.045 + p.flutterPhase) * 0.14));
    ctx.beginPath();
    ctx.ellipse(dir * 2.1, 1.8, 1.15, 3.3, dir * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Than va dau dom dom
  ctx.fillStyle = "rgba(41, 28, 16, 0.92)";
  ctx.beginPath();
  ctx.ellipse(0, -1.8, 1.35, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -4.1, 1.05, 0, Math.PI * 2);
  ctx.fill();

  // Den bung phat sang ro net
  ctx.fillStyle = `rgba(254, 240, 138, ${(0.72 + glow * 0.28).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(0, 3.1, 1.45, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(0, 3.6, 0.85, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawSunDustMote(ctx: CanvasRenderingContext2D, p: SeasonalParticle) {
  const pulse = 0.55 + 0.45 * Math.sin(p.swayPhase * 1.6);
  ctx.save();
  ctx.fillStyle = `rgba(254, 243, 199, ${(p.alpha * 0.42 * pulse).toFixed(2)})`;
  ctx.beginPath();
  ctx.arc(p.x, p.y, Math.max(1.1, p.size * 0.42), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawRainDrop(ctx: CanvasRenderingContext2D, p: SeasonalParticle) {
  const angle = Math.atan2(p.vy, p.vx);
  const dx = Math.cos(angle) * p.trailLen;
  const dy = Math.sin(angle) * p.trailLen;
  const tailX = p.x - dx;
  const tailY = p.y - dy;

  const grad = ctx.createLinearGradient(tailX, tailY, p.x, p.y);
  grad.addColorStop(0, "rgba(186, 230, 253, 0)");
  grad.addColorStop(0.65, `rgba(186, 230, 253, ${(p.alpha * 0.45).toFixed(2)})`);
  grad.addColorStop(1, `rgba(240, 249, 255, ${p.alpha.toFixed(2)})`);

  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(0.85, p.size * 0.45);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  ctx.lineTo(p.x, p.y);
  ctx.stroke();

  // Hat nuoc sang o mui giot mua
  if (p.depth > 0.45) {
    ctx.fillStyle = `rgba(240, 249, 255, ${Math.min(1, p.alpha + 0.15).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.8, p.size * 0.32), 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawRainSplash(ctx: CanvasRenderingContext2D, s: RainSplash) {
  const t = Math.min(1, s.age / s.maxAge);
  const fade = (1 - t) * s.alpha;
  const rx = 2.5 + t * s.radius;
  const ry = rx * 0.28;

  ctx.save();
  ctx.strokeStyle = `rgba(224, 242, 254, ${(fade * 0.68).toFixed(2)})`;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.ellipse(s.x, s.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Hai giot nuoc nho ban len theo hinh parabol
  if (t < 0.72) {
    const arcY = -Math.sin((t / 0.72) * Math.PI) * (s.radius * 0.55);
    const spread = t * (s.radius * 0.65);
    ctx.fillStyle = `rgba(240, 249, 255, ${(fade * 0.8).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(s.x - spread, s.y + arcY, 1.0, 0, Math.PI * 2);
    ctx.arc(s.x + spread, s.y + arcY, 1.0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function buildFractalBolt(
  segments: LightningSegment[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  displace: number,
  width: number,
  branchDepth: number,
) {
  if (displace < 6) {
    segments.push({ x1, y1, x2, y2, width, branchDepth });
    return;
  }
  const midX = (x1 + x2) / 2 + (Math.random() - 0.5) * displace;
  const midY = (y1 + y2) / 2 + (Math.random() - 0.5) * displace * 0.32;
  buildFractalBolt(segments, x1, y1, midX, midY, displace * 0.54, width, branchDepth);
  buildFractalBolt(segments, midX, midY, x2, y2, displace * 0.54, width, branchDepth);

  if (branchDepth < 2 && Math.random() < 0.36) {
    const angle = (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.45);
    const len = Math.hypot(x2 - midX, y2 - midY) * (0.68 + Math.random() * 0.38);
    const baseAngle = Math.atan2(y2 - y1, x2 - x1) + angle;
    buildFractalBolt(
      segments,
      midX,
      midY,
      midX + Math.cos(baseAngle) * len,
      midY + Math.sin(baseAngle) * len,
      displace * 0.44,
      Math.max(0.7, width * 0.52),
      branchDepth + 1,
    );
  }
}

export function spawnLightningStrike(width: number, height: number): LightningStrike {
  const originX = width * (0.12 + Math.random() * 0.76);
  const endX = originX + (Math.random() - 0.5) * Math.min(260, width * 0.28);
  const endY = height * (0.36 + Math.random() * 0.34);
  const segments: LightningSegment[] = [];
  buildFractalBolt(segments, originX, -8, endX, endY, Math.min(130, width * 0.16), 2.8, 0);
  return {
    segments,
    originX,
    ageMs: 0,
    durationMs: 420 + Math.random() * 140,
  };
}

export function drawLightningStrike(
  ctx: CanvasRenderingContext2D,
  strike: LightningStrike,
  width: number,
  height: number,
) {
  const p = Math.min(1, strike.ageMs / strike.durationMs);
  // Nhip chop kep thuc te: loe sang -> ha nhe -> loe lan hai -> tat dan
  const envelope =
    p < 0.16
      ? Math.sin((p / 0.16) * Math.PI * 0.5)
      : p < 0.32
        ? 0.25
        : p < 0.52
          ? 0.25 + 0.72 * Math.sin(((p - 0.32) / 0.2) * Math.PI * 0.5)
          : Math.max(0, Math.pow(1 - (p - 0.52) / 0.48, 2));

  if (envelope <= 0.01) return;

  // Anh sang bau troi lan toa tu diem phong dien (khong tao tia nhieu cuc)
  ctx.save();
  const skyFlash = ctx.createRadialGradient(
    strike.originX,
    height * 0.06,
    12,
    strike.originX,
    height * 0.22,
    Math.max(width, height) * 0.72,
  );
  skyFlash.addColorStop(0, `rgba(224, 242, 254, ${(0.22 * envelope).toFixed(3)})`);
  skyFlash.addColorStop(0.45, `rgba(186, 230, 253, ${(0.1 * envelope).toFixed(3)})`);
  skyFlash.addColorStop(1, "rgba(186, 230, 253, 0)");
  ctx.fillStyle = skyFlash;
  ctx.fillRect(0, 0, width, height);

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Lop quang tim/xanh ben ngoai
  for (const seg of strike.segments) {
    const branchAlpha = seg.branchDepth === 0 ? 1 : seg.branchDepth === 1 ? 0.62 : 0.38;
    ctx.strokeStyle = `rgba(147, 197, 253, ${(0.42 * envelope * branchAlpha).toFixed(3)})`;
    ctx.lineWidth = seg.width * 3.1;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();
  }

  // Loi tia set trang sang sac net
  for (const seg of strike.segments) {
    const branchAlpha = seg.branchDepth === 0 ? 1 : seg.branchDepth === 1 ? 0.72 : 0.48;
    ctx.strokeStyle = `rgba(248, 250, 252, ${(0.95 * envelope * branchAlpha).toFixed(3)})`;
    ctx.lineWidth = seg.width;
    ctx.beginPath();
    ctx.moveTo(seg.x1, seg.y1);
    ctx.lineTo(seg.x2, seg.y2);
    ctx.stroke();
  }
  ctx.restore();
}
