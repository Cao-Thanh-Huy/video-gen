import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS } from "../design/tokens";
import { CameraRig } from "../components/CameraRig";
import { BearCharacter, BullCharacter } from "../components/BullBearCharacters";
import { SpeedLines, Vignette } from "../components/Effects";
import {
  AnimatedEquityCurve,
  CandleDef,
  TradingChartCanvas,
} from "../components/TradingCharts";
import {
  RiskHudBg,
  TradingFloorBg,
  TradingStudioDefs,
} from "../backgrounds/TradingBackgrounds";

/** Shot 6 (235f): Quantitative HUD Stage — The 3 Risk Management Shields popping in sequentially! */
export const BB06ThreeShields: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Line 2 ("Mà vì thiếu ba lớp giáp: chờ đóng nến..., rủi ro 1%..., khóa cắt lỗ") starts at local frame 76
  const pop = (start: number) =>
    frame < start
      ? 0
      : spring({ frame: frame - start, fps, config: { damping: 12, stiffness: 185 } });

  const c1 = pop(82);
  const c2 = pop(126);
  const c3 = pop(170);

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.04}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <RiskHudBg />

        {/* Header Title */}
        <g transform="translate(960, 148)">
          <rect x={-380} y={-38} width={760} height={76} rx={38} fill="#111C33" stroke={COLORS.gold} strokeWidth={4} />
          <text x={0} y={12} textAnchor="middle" fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={34}>
            3 LỚP GIÁP SỐNG CÒN CỦA TRADER
          </text>
        </g>

        {/* Card 1: 01 · CHỜ ĐÓNG NẾN */}
        <g transform={`translate(350, 475) scale(${c1})`}>
          <rect x={-235} y={-225} width={470} height={450} rx={26} fill="#0F1B30" stroke={COLORS.bullGreenBright} strokeWidth={4.5} />
          <rect x={-64} y={-200} width={128} height={44} rx={22} fill={COLORS.bullGreenDark} />
          <text x={0} y={-171} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={22}>
            LỚP GIÁP 01
          </text>
          {/* Icon: Confirmed Green Candle + Check */}
          <g transform="translate(0, -52)">
            <circle cx={0} cy={0} r={74} fill="rgba(34, 197, 94, 0.16)" stroke={COLORS.bullGreenBright} strokeWidth={3} />
            <line x1={-16} y1={-46} x2={-16} y2={48} stroke={COLORS.bullGreenBright} strokeWidth={6} strokeLinecap="round" />
            <rect x={-32} y={-26} width={32} height={54} rx={5} fill={COLORS.bullGreenBright} stroke={COLORS.ink} strokeWidth={3} />
            <circle cx={34} cy={28} r={24} fill={COLORS.bullGreen} stroke={COLORS.ink} strokeWidth={3.5} />
            <polyline points="23,28 31,36 46,19" fill="none" stroke={COLORS.white} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <text x={0} y={76} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={31}>
            CHỜ ĐÓNG NẾN
          </text>
          <text x={0} y={118} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={22}>
            Không nhảy vào giữa cây nến
          </text>
          <text x={0} y={150} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={22}>
            Tránh 90% bẫy Fakeout
          </text>
        </g>

        {/* Card 2: 02 · RỦI RO MAX 1% */}
        <g transform={`translate(960, 475) scale(${c2})`}>
          <rect x={-235} y={-225} width={470} height={450} rx={26} fill="#0F1B30" stroke={COLORS.gold} strokeWidth={4.5} />
          <rect x={-64} y={-200} width={128} height={44} rx={22} fill="#B45309" />
          <text x={0} y={-171} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={22}>
            LỚP GIÁP 02
          </text>
          {/* Icon: Golden Risk Shield 1% */}
          <g transform="translate(0, -52)">
            <path
              d="M 0 -72 L 62 -46 L 56 16 C 52 52 24 72 0 82 C -24 72 -52 52 -56 16 L -62 -46 Z"
              fill={COLORS.gold}
              stroke={COLORS.ink}
              strokeWidth={5}
              strokeLinejoin="round"
            />
            <text x={0} y={18} textAnchor="middle" fill={COLORS.ink} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={42}>
              1%
            </text>
          </g>
          <text x={0} y={76} textAnchor="middle" fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={31}>
            RỦI RO TỐI ĐA 1%
          </text>
          <text x={0} y={118} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={22}>
            Thua 5 lệnh liên tiếp vẫn còn
          </text>
          <text x={0} y={150} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={22}>
            95% vốn để lật ngược thế cờ
          </text>
        </g>

        {/* Card 3: 03 · KHÓA CHẶT CẮT LỖ */}
        <g transform={`translate(1570, 475) scale(${c3})`}>
          <rect x={-235} y={-225} width={470} height={450} rx={26} fill="#0F1B30" stroke={COLORS.skyBlue} strokeWidth={4.5} />
          <rect x={-64} y={-200} width={128} height={44} rx={22} fill="#1D4ED8" />
          <text x={0} y={-171} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={22}>
            LỚP GIÁP 03
          </text>
          {/* Icon: Locked Stop Loss Padlock */}
          <g transform="translate(0, -52)">
            <path d="M -30 -16 L -30 -40 C -30 -66 30 -66 30 -40 L 30 -16" fill="none" stroke="#93C5FD" strokeWidth={12} strokeLinecap="round" />
            <rect x={-48} y={-16} width={96} height={78} rx={14} fill={COLORS.skyBlue} stroke={COLORS.ink} strokeWidth={5} />
            <text x={0} y={35} textAnchor="middle" fill={COLORS.ink} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={34}>
              SL
            </text>
          </g>
          <text x={0} y={76} textAnchor="middle" fill="#93C5FD" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={31}>
            KHÓA CẮT LỖ CỐ ĐỊNH
          </text>
          <text x={0} y={118} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={22}>
            Đặt SL ngay khi vào lệnh
          </text>
          <text x={0} y={150} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={22}>
            Tuyệt đối không dịch SL xa hơn
          </text>
        </g>

        {/* Bottom Framing: Disciplined Bull vs Calm Bear */}
        <BullCharacter
          mood="disciplined"
          showGlasses
          x={250}
          y={940}
          scale={0.94}
          facing="right"
          seed={9}
        />
        <BearCharacter
          mood="calm"
          x={1670}
          y={940}
          scale={0.94}
          facing="left"
          seed={10}
        />

        <Vignette strength={0.22} />
      </svg>
    </CameraRig>
  );
};

/** Shot 7 (221f): Disciplined Bull skips Fakeout, waits patiently for Support Retest + Bullish Pinbar! */
export const BB07DisciplinedWait: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const candles: CandleDef[] = [
    { open: 2675, high: 2681, low: 2674, close: 2680, volume: 0.45, appearFrame: 0 },
    { open: 2680, high: 2684.6, low: 2679, close: 2684.2, volume: 0.55, appearFrame: 0 },
    // Fakeout candle already rejected
    { open: 2684.2, high: 2691.5, low: 2680, close: 2681, volume: 0.9, appearFrame: 0 },
    // Pullback down toward Support 2668
    { open: 2681, high: 2681.5, low: 2674, close: 2675, volume: 0.65, appearFrame: 20 },
    { open: 2675, high: 2675.8, low: 2669.2, close: 2670, volume: 0.52, appearFrame: 56 },
    // Bullish Pinbar (long lower rejection wick at Support 2668!)
    { open: 2670, high: 2672.6, low: 2665.2, close: 2672.0, volume: 0.96, appearFrame: 112 },
    // Clean bullish confirmation close!
    { open: 2672.0, high: 2675.8, low: 2671.5, close: 2675.0, volume: 0.85, appearFrame: 158 },
  ];

  const confirmPop = frame < 158 ? 0 : spring({ frame: frame - 158, fps, config: { damping: 12, stiffness: 200 } });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.04}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <TradingFloorBg />

        {/* Calm Disciplined Bull with glasses watching cleanly on left */}
        <BullCharacter
          mood="disciplined"
          showGlasses
          x={215}
          y={750}
          scale={1.24}
          tilt={3}
          facing="right"
          leftHand={{ x: -34, y: 18 }}
          rightHand={{ x: 34, y: 18 }}
          seed={11}
        />
        <g transform="translate(215, 922)">
          <rect x={-148} y={-26} width={296} height={52} rx={16} fill="#064E3B" stroke={COLORS.bullGreenBright} strokeWidth={3} />
          <text x={0} y={8} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={21}>
            BÒ KỶ LUẬT · KIÊN NHẪN
          </text>
        </g>

        {/* Clean Institutional Chart showing Support + Pinbar Confirmation */}
        <TradingChartCanvas
          x={430}
          y={108}
          width={1390}
          height={750}
          symbol="XAUUSD"
          timeframe="M15"
          priceMin={2660}
          priceMax={2695}
          candles={candles}
          livePriceLabel={frame < 112 ? "2670.00" : frame < 158 ? "2672.00 ▲" : "2675.00 ▲"}
          livePriceColor={frame >= 112 ? COLORS.bullGreenDark : "#334155"}
          zones={[
            {
              priceTop: 2688,
              priceBottom: 2684.5,
              label: "KHÁNG CỰ · 2685",
              color: COLORS.gold,
              textColor: COLORS.goldBright,
              dashed: true,
            },
            {
              priceTop: 2670.5,
              priceBottom: 2665.5,
              label: "VÙNG HỖ TRỢ · DEMAND ZONE (2668)",
              color: COLORS.bullGreenBright,
              textColor: "#86EFAC",
              dashed: false,
            },
          ]}
          highlightCrossIndex={{
            index: 2,
            price: 2691.5,
            label: "BỎ QUA FAKEOUT!",
            appearFrame: 36,
          }}
        />

        {/* Bullish Pinbar + Confirmation Callout Pill */}
        {frame >= 158 && (
          <g transform={`translate(1415, 650) scale(${confirmPop})`}>
            <rect x={-196} y={-34} width={392} height={68} rx={18} fill={COLORS.bullGreenDark} stroke={COLORS.bullGreenBright} strokeWidth={4} />
            <text x={0} y={10} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
              ✓ NẾN RÚT CHÂN XÁC NHẬN!
            </text>
          </g>
        )}

        <Vignette strength={0.2} />
      </svg>
    </CameraRig>
  );
};

/** Shot 8 (180f, Voice: Thái Sơn — Bull!): Long Position Box (SL -1% / TP +3R 1:3) — Bear fails to break Support, Price hits TP! */
export const BB08RRExecution: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const hitTP = frame >= 120;
  const tpPop = frame < 120 ? 0 : spring({ frame: frame - 120, fps, config: { damping: 10, stiffness: 220 } });

  const candles: CandleDef[] = [
    { open: 2675, high: 2675.8, low: 2669.2, close: 2670, volume: 0.48, appearFrame: 0 },
    { open: 2670, high: 2672.6, low: 2665.2, close: 2672.0, volume: 0.9, appearFrame: 0 },
    // Entry candle at 2672
    { open: 2672.0, high: 2675.5, low: 2671.2, close: 2674.8, volume: 0.72, appearFrame: 12 },
    // Bear tries pushing down slightly -> stops well above SL 2666.5!
    { open: 2674.8, high: 2675.2, low: 2670.4, close: 2671.8, volume: 0.62, appearFrame: 40 },
    // Strong institutional markup straight to TP 2688.5!
    { open: 2671.8, high: 2678.5, low: 2671.5, close: 2678.0, volume: 0.85, appearFrame: 68 },
    { open: 2678.0, high: 2684.0, low: 2677.5, close: 2683.4, volume: 0.92, appearFrame: 94 },
    { open: 2683.4, high: 2689.5, low: 2682.8, close: 2688.8, volume: 1.0, appearFrame: 118 },
  ];

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.045}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <TradingFloorBg />

        {/* Disciplined Bull speaking calmly on left */}
        <BullCharacter
          mood="disciplined"
          showGlasses
          x={205}
          y={750}
          scale={1.2}
          tilt={4}
          facing="right"
          speaking={frame <= 170}
          leftHand={{ x: -80, y: 15 }}
          rightHand={{ x: 105, y: -38 }}
          seed={12}
        />

        {/* Chart with TradingView Long Position R:R 1:3 Box */}
        <TradingChartCanvas
          x={405}
          y={112}
          width={1110}
          height={740}
          symbol="XAUUSD"
          timeframe="M15"
          priceMin={2660}
          priceMax={2695}
          candles={candles}
          livePriceLabel={hitTP ? "2688.80 TP!" : "2678.00 ▲"}
          livePriceColor={hitTP ? COLORS.bullGreen : COLORS.bullGreenDark}
          longBox={{
            startIndex: 2,
            endIndex: 6,
            entry: 2672,
            sl: 2666.5,
            tp: 2688.5,
            appearFrame: 6,
          }}
        />

        {/* Bear on right tries pushing down at frame 40, then SHOCKED when price shoots to TP! */}
        <BearCharacter
          mood={frame >= 94 ? "shock" : "angry"}
          x={1715}
          y={745}
          scale={1.22}
          tilt={frame >= 94 ? 8 : -6}
          facing="left"
          leftHand={{ x: -95, y: frame >= 94 ? -60 : 28 }}
          rightHand={{ x: 95, y: frame >= 94 ? -60 : 28 }}
          seed={13}
        />

        {/* Celebratory TP +3R Banner when candle touches TP line! */}
        {hitTP && (
          <g transform={`translate(960, 932) scale(${tpPop})`}>
            <rect x={-320} y={-36} width={640} height={72} rx={36} fill={COLORS.bullGreen} stroke={COLORS.ink} strokeWidth={5} />
            <text x={0} y={11} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={32}>
              ✓ CHẠM TAKE PROFIT +3R (+3.0%)!
            </text>
          </g>
        )}

        <Vignette strength={0.2} />
      </svg>
    </CameraRig>
  );
};

/** Shot 9 (234f): Full-Width Real-Time Animated Equity Curve (FOMO -48% vs Disciplined 1% +24.5%) */
export const BB09EquityCurve: React.FC = () => {
  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.035}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <RiskHudBg />

        <AnimatedEquityCurve x={115} y={96} width={1690} height={690} />

        {/* Bottom framing: Bear below FOMO crash vs Disciplined Bull below Steady Growth */}
        <BearCharacter
          mood="smirk"
          x={260}
          y={945}
          scale={0.88}
          facing="right"
          seed={14}
        />
        <g transform="translate(650, 922)">
          <rect x={-235} y={-40} width={470} height={80} rx={18} fill="#2A0E14" stroke={COLORS.bearRed} strokeWidth={3.5} />
          <text x={0} y={-4} textAnchor="middle" fill="#FCA5A5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
            CẢM XÚC · KHÔNG CẮT LỖ
          </text>
          <text x={0} y={26} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={20}>
            Thắng nhỏ, thua 1 lệnh bay nửa tài khoản
          </text>
        </g>

        <g transform="translate(1270, 922)">
          <rect x={-235} y={-40} width={470} height={80} rx={18} fill="#064E3B" stroke={COLORS.bullGreenBright} strokeWidth={3.5} />
          <text x={0} y={-4} textAnchor="middle" fill={COLORS.bullGreenBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
            KỶ LUẬT 1% · R:R 1:3 · BOT MT5
          </text>
          <text x={0} y={26} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={20}>
            Lỗ nhỏ kiểm soát · Lãi kép đều đặn
          </text>
        </g>
        <BullCharacter
          mood="disciplined"
          showGlasses
          x={1660}
          y={945}
          scale={0.88}
          facing="left"
          seed={15}
        />

        <Vignette strength={0.2} />
      </svg>
    </CameraRig>
  );
};

/** Shot 10 (196f): Institutional Climax Outro — Disciplined Bull & Respectful Bear flanking Mastery Summary Card */
export const BB10OutroClimax: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Line 2 ("Hãy để kỷ luật và quản trị vốn giúp bạn thắng cả đường dài!") starts at local frame 75
  const climax = frame >= 75;
  const cardPop = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 14, stiffness: 140 } });
  const badgePop = frame < 75 ? 0 : spring({ frame: frame - 75, fps, config: { damping: 11, stiffness: 200 } });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.055}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <RiskHudBg />

        {climax && <SpeedLines cx={960} cy={520} color="#FBBF24" opacity={0.24} />}
        <circle cx={960} cy={520} r={440} fill="url(#goldAura)" opacity={climax ? 0.9 : 0.45} />

        {/* Left: Disciplined Pro Bull */}
        <BullCharacter
          mood="disciplined"
          showGlasses
          x={310}
          y={755}
          scale={1.36}
          tilt={4}
          facing="right"
          leftHand={{ x: -86, y: 12 }}
          rightHand={{ x: 102, y: -42 }}
          seed={16}
        />

        {/* Right: Respectful Institutional Bear */}
        <BearCharacter
          mood="respect"
          x={1610}
          y={755}
          scale={1.36}
          tilt={-4}
          facing="left"
          leftHand={{ x: -86, y: 12 }}
          rightHand={{ x: 102, y: -32 }}
          seed={17}
        />

        {/* Center Institutional Brand Summary Card */}
        <g transform={`translate(960, 515) scale(${cardPop})`}>
          <rect x={-410} y={-285} width={820} height={570} rx={30} fill="rgba(11, 19, 36, 0.94)" stroke={COLORS.gold} strokeWidth={5} />

          {/* Top pill */}
          <rect x={-210} y={-246} width={420} height={50} rx={25} fill="#1E293B" stroke={COLORS.gold} strokeWidth={2.5} />
          <text x={0} y={-213} textAnchor="middle" fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={22}>
            NGUYÊN TẮC VÀNG TRONG TRADING
          </text>

          {/* Main Quote */}
          <text x={0} y={-118} textAnchor="middle" fill="#CBD5E1" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={30}>
            Đừng cố thắng từng cây nến
          </text>
          <text x={0} y={-52} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={48}>
            THẮNG CẢ ĐƯỜNG DÀI!
          </text>

          {/* Mini Glowing Rising Equity Sparkline */}
          <g transform="translate(-310, 4)">
            <rect x={0} y={0} width={620} height={118} rx={18} fill="#08101F" stroke="#24344D" strokeWidth={3} />
            <polyline
              points="32,92 108,76 164,84 248,58 310,66 402,38 476,46 588,18"
              fill="none"
              stroke={COLORS.bullGreenBright}
              strokeWidth={7}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={588} cy={18} r={10} fill={COLORS.goldBright} stroke={COLORS.ink} strokeWidth={3} />
          </g>

          {/* 3 Final Pillar Pills */}
          <g transform={`translate(0, 194) scale(${0.85 + badgePop * 0.15})`}>
            <rect x={-355} y={-32} width={220} height={64} rx={16} fill="#064E3B" stroke={COLORS.bullGreenBright} strokeWidth={3.5} />
            <text x={-245} y={9} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
              RỦI RO 1%
            </text>

            <rect x={-110} y={-32} width={220} height={64} rx={16} fill="#422006" stroke={COLORS.gold} strokeWidth={3.5} />
            <text x={0} y={9} textAnchor="middle" fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
              R:R ≥ 1:3
            </text>

            <rect x={135} y={-32} width={220} height={64} rx={16} fill="#1E3A8A" stroke={COLORS.skyBlue} strokeWidth={3.5} />
            <text x={245} y={9} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
              BOT MT5 AUTO
            </text>
          </g>
        </g>

        <Vignette strength={0.22} />
      </svg>
    </CameraRig>
  );
};
