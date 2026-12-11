import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, STROKE } from "../design/tokens";
import { CameraRig } from "../components/CameraRig";
import { BearCharacter, BullCharacter } from "../components/BullBearCharacters";
import { Vignette } from "../components/Effects";
import { CandleDef, TradingChartCanvas } from "../components/TradingCharts";
import {
  SplitArenaBg,
  TradingFloorBg,
  TradingStudioDefs,
} from "../backgrounds/TradingBackgrounds";

/** Shot 1 (209f): Diagonal Split Face-Off — Bull (Phe Mua) vs Bear (Phe Bán) battling over XAUUSD candle */
export const BB01IntroFaceoff: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const bullIn = spring({ frame, fps, config: { damping: 14, stiffness: 120 } });
  const bearIn = spring({ frame: Math.max(0, frame - 6), fps, config: { damping: 14, stiffness: 120 } });
  const bullBadge = frame < 85 ? 0 : spring({ frame: frame - 85, fps, config: { damping: 12, stiffness: 190 } });
  const bearBadge = frame < 135 ? 0 : spring({ frame: frame - 135, fps, config: { damping: 12, stiffness: 190 } });

  // Center battling candlestick oscillates bull/bear cleanly
  const wave = Math.sin(frame * 0.14);
  const isGreen = wave >= 0;
  const bodyH = 44 + Math.abs(wave) * 76;

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.05}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <SplitArenaBg />

        {/* Top Headline Pill */}
        <g transform="translate(960, 128)">
          <rect x={-390} y={-34} width={780} height={68} rx={34} fill="rgba(9, 16, 30, 0.92)" stroke={COLORS.gold} strokeWidth={3.5} />
          <text x={0} y={11} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={30}>
            BÒ vs GẤU · CUỘC CHIẾN TRÊN BIỂU ĐỒ
          </text>
        </g>

        {/* Left: BULL (Phe Mua) */}
        <BullCharacter
          mood="confident"
          x={interpolate(bullIn, [0, 1], [240, 445])}
          y={685}
          scale={1.48}
          tilt={5}
          facing="right"
          leftHand={{ x: -95, y: 15 }}
          rightHand={{ x: 112, y: -22 }}
          seed={1}
        />

        {/* Right: BEAR (Phe Bán) */}
        <BearCharacter
          mood="smirk"
          x={interpolate(bearIn, [0, 1], [1680, 1475])}
          y={685}
          scale={1.48}
          tilt={-5}
          facing="left"
          leftHand={{ x: -95, y: 15 }}
          rightHand={{ x: 112, y: -22 }}
          seed={2}
        />

        {/* Center Battling Candlestick Medallion */}
        <g transform="translate(960, 560)">
          <circle cx={0} cy={0} r={118} fill="#0B1324" stroke={COLORS.goldBright} strokeWidth={6} />
          <circle cx={0} cy={0} r={100} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={2.5} strokeDasharray="8 8" />
          {/* Live Wick + Body */}
          <line x1={0} y1={-84} x2={0} y2={84} stroke={isGreen ? COLORS.bullGreenBright : COLORS.bearRed} strokeWidth={7} strokeLinecap="round" />
          <rect
            x={-26}
            y={isGreen ? -bodyH * 0.7 : -bodyH * 0.3}
            width={52}
            height={bodyH}
            rx={8}
            fill={isGreen ? COLORS.bullGreenBright : COLORS.bearRed}
            stroke={COLORS.ink}
            strokeWidth={3.5}
          />
          <rect x={-48} y={94} width={96} height={36} rx={18} fill={COLORS.gold} stroke={COLORS.ink} strokeWidth={3.5} />
          <text x={0} y={119} textAnchor="middle" fill={COLORS.ink} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={22}>
            VS
          </text>
        </g>

        {/* Bull Label Badge (pops when narrator says "Bò đại diện phe Mua") */}
        <g transform={`translate(445, 925) scale(${bullBadge})`}>
          <rect x={-230} y={-40} width={460} height={80} rx={20} fill="#064E3B" stroke={COLORS.bullGreenBright} strokeWidth={4.5} />
          <text x={0} y={-4} textAnchor="middle" fill={COLORS.bullGreenBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={30}>
            BÒ · PHE MUA (BULL ▲)
          </text>
          <text x={0} y={26} textAnchor="middle" fill="#D1FAE5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={20}>
            Đẩy giá tăng · Tìm điểm Breakout
          </text>
        </g>

        {/* Bear Label Badge (pops when narrator says "và Gấu đại diện phe Bán") */}
        <g transform={`translate(1475, 925) scale(${bearBadge})`}>
          <rect x={-230} y={-40} width={460} height={80} rx={20} fill="#450A0A" stroke={COLORS.bearRed} strokeWidth={4.5} />
          <text x={0} y={-4} textAnchor="middle" fill="#FCA5A5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={30}>
            GẤU · PHE BÁN (BEAR ▼)
          </text>
          <text x={0} y={26} textAnchor="middle" fill="#FEE2E2" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={20}>
            Ép giá giảm · Săn thanh khoản
          </text>
        </g>

        <Vignette strength={0.22} />
      </svg>
    </CameraRig>
  );
};

/** Shot 2 (175f): Live XAUUSD Chart — 3 Green Candles approaching Resistance 2685 while Bear lurks above */
export const BB02ResistanceSetup: React.FC = () => {
  const frame = useCurrentFrame();

  const candles: CandleDef[] = [
    { open: 2666, high: 2669, low: 2664, close: 2667.5, volume: 0.32, appearFrame: 0 },
    { open: 2667.5, high: 2668.5, low: 2665, close: 2666, volume: 0.28, appearFrame: 0 },
    { open: 2666, high: 2670.5, low: 2665.5, close: 2670, volume: 0.42, appearFrame: 8 },
    { open: 2670, high: 2676, low: 2669.2, close: 2675, volume: 0.65, appearFrame: 34 },
    { open: 2675, high: 2680.8, low: 2674, close: 2679.8, volume: 0.78, appearFrame: 68 },
    { open: 2679.8, high: 2684.8, low: 2678.8, close: 2684.4, volume: 0.92, appearFrame: 102 },
  ];

  const livePrice = frame < 34 ? "2670.00 ▲" : frame < 68 ? "2675.00 ▲" : frame < 102 ? "2679.80 ▲" : "2684.40 ▲";

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.045}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <TradingFloorBg />

        {/* Central Real OHLC Chart */}
        <TradingChartCanvas
          x={415}
          y={110}
          width={1090}
          height={720}
          symbol="XAUUSD"
          timeframe="M15"
          priceMin={2660}
          priceMax={2694}
          candles={candles}
          livePriceLabel={livePrice}
          livePriceColor={COLORS.bullGreenDark}
          zones={[
            {
              priceTop: 2688,
              priceBottom: 2684.5,
              label: "KHÁNG CỰ · VÙNG THANH KHOẢN (2685)",
              color: COLORS.gold,
              textColor: COLORS.goldBright,
              dashed: true,
            },
          ]}
        />

        {/* Bull bottom-left cheering the 3 green candles */}
        <BullCharacter
          mood="confident"
          x={205}
          y={750}
          scale={1.18}
          tilt={6}
          facing="right"
          leftHand={{ x: -80, y: 15 }}
          rightHand={{ x: 108, y: -48 }}
          seed={3}
        />

        {/* Bear lurking near Resistance level on upper-right waiting to trap */}
        <BearCharacter
          mood="smirk"
          x={1710}
          y={530}
          scale={1.16}
          tilt={-7}
          facing="left"
          leftHand={{ x: -85, y: 12 }}
          rightHand={{ x: 96, y: -10 }}
          seed={4}
        />
        <g transform="translate(1710, 710)">
          <rect x={-135} y={-24} width={270} height={48} rx={14} fill="#450A0A" stroke={COLORS.bearRed} strokeWidth={3} />
          <text x={0} y={8} textAnchor="middle" fill="#FCA5A5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={20}>
            ĐỢI BẪY PHÁ ĐỈNH...
          </text>
        </g>

        {/* Bottom Caption Strip */}
        <g transform="translate(960, 932)">
          <rect x={-360} y={-32} width={720} height={64} rx={32} fill="#111C33" stroke="#334155" strokeWidth={3} />
          <text x={0} y={10} textAnchor="middle" fill="#E2E8F0" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={26}>
            3 NẾN XANH LIÊN TIẾP TIẾN SÁT KHÁNG CỰ 2685
          </text>
        </g>

        <Vignette strength={0.2} />
      </svg>
    </CameraRig>
  );
};

/** Shot 3 (141f, Voice: Thái Sơn — Bull!): FOMO Bull slams BUY 1.0 LOT with NO STOP LOSS! */
export const BB03BullFomo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const clicked = frame >= 74;
  const pressAnim = spring({
    frame: Math.max(0, frame - 74),
    fps,
    config: { damping: 10, stiffness: 260 },
  });
  const btnScale = clicked ? interpolate(pressAnim, [0, 0.35, 1], [1, 0.9, 1.04]) : 1;
  const blinkWarn = Math.sin(frame * 0.4) > 0;

  return (
    <CameraRig
      startFrame={68}
      endFrame={96}
      zoomFrom={1.0}
      zoomTo={1.08}
      shakeAt={74}
      shakeDuration={12}
      shakeIntensity={10}
    >
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <TradingFloorBg />

        {/* Hype emerald/gold radial glow behind greedy Bull */}
        <circle cx={520} cy={620} r={390} fill="url(#bullAura)" />

        {/* Greedy Bull shouting & slamming BUY */}
        <BullCharacter
          mood="greedy"
          x={520}
          y={735}
          scale={1.48}
          tilt={clicked ? 10 : 4}
          facing="right"
          speaking={frame <= 134}
          leftHand={{ x: -102, y: -35 }}
          rightHand={clicked ? { x: 240, y: 12 } : { x: 165, y: -70 }}
          seed={5}
        />

        {/* Speech Callout Bubble from Bull */}
        <g transform="translate(470, 220)">
          <rect x={-295} y={-52} width={590} height={104} rx={24} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={5} />
          <polygon points="40,50 68,84 92,50" fill={COLORS.white} stroke={COLORS.ink} strokeWidth={5} strokeLinejoin="round" />
          <rect x={36} y={38} width={60} height={16} fill={COLORS.white} />
          <text x={0} y={-6} textAnchor="middle" fill={COLORS.bullGreenDark} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={30}>
            PHÁ ĐỈNH RỒI!!
          </text>
          <text x={0} y={30} textAnchor="middle" fill={COLORS.ink} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
            Vào ngay BUY khối lượng lớn kẻo lỡ tàu!
          </text>
        </g>

        {/* Big MT5 Order Execution Panel on Right */}
        <g transform="translate(960, 145)">
          <rect x={0} y={0} width={810} height={740} rx={24} fill="#0F172A" stroke={COLORS.bullGreenBright} strokeWidth={4.5} />
          <rect x={0} y={0} width={810} height={74} rx={22} fill="#1E293B" />
          <text x={36} y={48} fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={28}>
            MT5 ORDER · XAUUSD (GOLD)
          </text>
          <rect x={600} y={17} width={180} height={40} rx={12} fill={COLORS.bullGreenDark} />
          <text x={690} y={44} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={22}>
            2689.50 ▲
          </text>

          {/* Mini spike chart */}
          <g transform="translate(42, 104)">
            <rect x={0} y={0} width={726} height={185} rx={14} fill="#08101F" stroke="#24344D" strokeWidth={2.5} />
            <line x1={18} y1={72} x2={708} y2={72} stroke={COLORS.gold} strokeWidth={3} strokeDasharray="10 8" />
            <text x={32} y={58} fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={18}>
              KHÁNG CỰ 2685 (ĐANG CHỌC THỦNG!)
            </text>
            {/* Candles spiking above resistance */}
            <rect x={150} y={115} width={28} height={46} rx={3} fill={COLORS.bullGreenBright} />
            <rect x={250} y={92} width={28} height={60} rx={3} fill={COLORS.bullGreenBright} />
            <rect x={350} y={76} width={28} height={56} rx={3} fill={COLORS.bullGreenBright} />
            {/* Breakout FOMO candle */}
            <line x1={464} y1={20} x2={464} y2={115} stroke={COLORS.bullGreenBright} strokeWidth={5} />
            <rect x={448} y={28} width={32} height={74} rx={4} fill={COLORS.bullGreenBright} />
            <rect x={510} y={24} width={186} height={38} rx={10} fill={COLORS.gold} />
            <text x={603} y={49} textAnchor="middle" fill={COLORS.ink} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={19}>
              CHƯA ĐÓNG NẾN!
            </text>
          </g>

          {/* Order Parameters */}
          <g transform="translate(42, 326)">
            <rect x={0} y={0} width={346} height={116} rx={16} fill="#162238" stroke="#334155" strokeWidth={3} />
            <text x={24} y={38} fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={20}>
              KHỐI LƯỢNG (VOLUME)
            </text>
            <text x={24} y={88} fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={38}>
              1.00 LOT
            </text>

            <rect
              x={380}
              y={0}
              width={346}
              height={116}
              rx={16}
              fill={blinkWarn ? "#450A0A" : "#2D0E14"}
              stroke={COLORS.bearRed}
              strokeWidth={3.5}
            />
            <text x={404} y={38} fill="#FCA5A5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={20}>
              CẮT LỖ (STOP LOSS)
            </text>
            <text x={404} y={88} fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={34}>
              KHÔNG ĐẶT ⚠
            </text>
          </g>

          {/* Giant BUY Button */}
          <g transform={`translate(405, 590) scale(${btnScale})`}>
            <rect x={-360} y={-68} width={720} height={136} rx={24} fill={COLORS.bullGreen} stroke={COLORS.ink} strokeWidth={6} />
            <text x={0} y={14} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={44}>
              {clicked ? "✓ ĐÃ KHỚP BUY 1.00 LOT!" : "BUY BY MARKET ▲"}
            </text>
          </g>
        </g>

        <Vignette strength={0.2} />
      </svg>
    </CameraRig>
  );
};

/** Shot 4 (157f, Voice: Adam bựa — Bear!): Bear slams price down -> Real-time Fakeout Liquidity Sweep + Engulfing! */
export const BB04BearSweep: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const slammed = frame >= 38;
  const slamSpring = spring({
    frame: Math.max(0, frame - 38),
    fps,
    config: { damping: 10, stiffness: 220 },
  });

  const candles: CandleDef[] = [
    { open: 2670, high: 2676, low: 2669, close: 2675, volume: 0.5, appearFrame: 0 },
    { open: 2675, high: 2680.8, low: 2674, close: 2679.8, volume: 0.65, appearFrame: 0 },
    { open: 2679.8, high: 2684.8, low: 2678.8, close: 2684.4, volume: 0.72, appearFrame: 0 },
    // THE LIQUIDITY SWEEP CANDLE: spikes to 2692, then Bear slams it to close red at 2681!
    {
      open: 2684.4,
      high: 2692,
      low: 2680,
      close: 2681.2,
      volume: 1.0,
      appearFrame: 0,
      sweep: { peakHigh: 2692, peakFrame: 38, retractEndFrame: 66 },
    },
    // Bearish Engulfing dump candles
    { open: 2681.2, high: 2682, low: 2671.5, close: 2672.5, volume: 0.95, appearFrame: 70 },
    { open: 2672.5, high: 2673.2, low: 2665.5, close: 2666.8, volume: 0.88, appearFrame: 98 },
  ];

  const livePrice = frame < 38 ? "2691.50 ▲" : frame < 70 ? "2681.20 ▼" : frame < 98 ? "2672.50 ▼" : "2666.80 ▼";

  return (
    <CameraRig
      zoomFrom={1.0}
      zoomTo={1.05}
      shakeAt={38}
      shakeDuration={16}
      shakeIntensity={14}
    >
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <TradingFloorBg alertRed={slammed} />
        <circle cx={1550} cy={620} r={400} fill="url(#bearAura)" />

        {/* Live Liquidity Sweep Chart */}
        <TradingChartCanvas
          x={96}
          y={112}
          width={1180}
          height={720}
          symbol="XAUUSD"
          timeframe="M15"
          priceMin={2660}
          priceMax={2696}
          candles={candles}
          livePriceLabel={livePrice}
          livePriceColor={slammed ? COLORS.bearRed : COLORS.bullGreenDark}
          zones={[
            {
              priceTop: 2688,
              priceBottom: 2684.5,
              label: "VÙNG QUÉT THANH KHOẢN (STOP HUNT)",
              color: COLORS.bearRed,
              textColor: "#FCA5A5",
              dashed: true,
            },
          ]}
          highlightCrossIndex={{
            index: 3,
            price: 2692,
            label: "PHÁ VỠ GIẢ (FAKEOUT)!",
            appearFrame: 56,
          }}
        />

        {/* Bear smashing down & laughing! */}
        <BearCharacter
          mood={frame < 75 ? "angry" : "smirk"}
          x={1575}
          y={735 + (slammed ? interpolate(slamSpring, [0, 0.4, 1], [-80, 14, 0]) : -40)}
          scale={1.45}
          tilt={slammed ? -9 : 4}
          facing="left"
          speaking={frame <= 148}
          leftHand={{ x: -118, y: slammed ? 42 : -115 }}
          rightHand={{ x: 118, y: slammed ? 42 : -115 }}
          seed={6}
        />

        {/* Bear Speech Callout */}
        <g transform="translate(1545, 222)">
          <rect x={-290} y={-52} width={580} height={104} rx={24} fill="#450A0A" stroke={COLORS.bearRed} strokeWidth={4.5} />
          <text x={0} y={-6} textAnchor="middle" fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={28}>
            CẢM ƠN THANH KHOẢN NHÉ!
          </text>
          <text x={0} y={30} textAnchor="middle" fill="#FEE2E2" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={22}>
            Phe Mua hưng phấn nhất = Phe Bán xả hàng!
          </text>
        </g>

        <Vignette strength={0.22} />
      </svg>
    </CameraRig>
  );
};

/** Shot 5 (188f): Bull in painful Floating Drawdown (-42%), No SL, Margin Call bar shrinking! */
export const BB05DrawdownPain: React.FC = () => {
  const frame = useCurrentFrame();

  const lossVal = Math.round(interpolate(frame, [10, 150], [-115, -420], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  }));
  const lossPct = (lossVal / 10).toFixed(1);
  const marginPct = Math.round(interpolate(frame, [10, 150], [72, 21], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  }));
  const blink = Math.sin(frame * 0.38) > 0;

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.055}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <TradingStudioDefs />
        <TradingFloorBg alertRed />

        {/* Stressed sweating Bull on left */}
        <BullCharacter
          mood="sad"
          x={290}
          y={750}
          scale={1.32}
          tilt={-6}
          facing="right"
          showSweat
          leftHand={{ x: -62, y: -62 }}
          rightHand={{ x: 62, y: -62 }}
          seed={7}
        />

        {/* MT5 Painful Drawdown Dashboard Center */}
        <g transform="translate(530, 145)">
          <rect x={0} y={0} width={860} height={700} rx={24} fill="#101828" stroke={COLORS.bearRed} strokeWidth={5} />
          <rect x={0} y={0} width={860} height={74} rx={22} fill="#450A0A" />
          <text x={36} y={48} fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={27}>
            TÀI KHOẢN MT5 · ĐANG GỒNG LỖ (BUY 1.00 LOT)
          </text>

          {/* Giant Floating Loss Number */}
          <text x={430} y={165} textAnchor="middle" fill="#FCA5A5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
            LỢI NHUẬN TẠM TÍNH (FLOATING PnL)
          </text>
          <text x={430} y={272} textAnchor="middle" fill={COLORS.bearRed} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={98}>
            {`${lossVal}$`}
          </text>
          <rect x={285} y={302} width={290} height={52} rx={26} fill={blink ? COLORS.bearRed : "#7F1D1D"} />
          <text x={430} y={336} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={28}>
            {`${lossPct}% TÀI KHOẢN`}
          </text>

          {/* Margin Level Bar shrinking toward Danger */}
          <g transform="translate(58, 412)">
            <text x={0} y={0} fill="#CBD5E1" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={22}>
              MỨC KÝ QUỸ (MARGIN LEVEL)
            </text>
            <text x={744} y={0} textAnchor="end" fill={COLORS.bearRed} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={24}>
              {`${marginPct}% · NGUY HIỂM!`}
            </text>
            <rect x={0} y={18} width={744} height={38} rx={19} fill="#1E293B" stroke="#334155" strokeWidth={3} />
            <rect x={4} y={22} width={Math.max(40, (736 * marginPct) / 100)} height={30} rx={15} fill={COLORS.bearRed} />
          </g>

          {/* 2 Warning Pills at Bottom */}
          <g transform="translate(58, 535)">
            <rect x={0} y={0} width={352} height={96} rx={16} fill="#2A0E14" stroke={COLORS.bearRed} strokeWidth={3} />
            <text x={176} y={40} textAnchor="middle" fill="#FCA5A5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={21}>
              STOP LOSS
            </text>
            <text x={176} y={76} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={28}>
              KHÔNG CÓ ✗
            </text>

            <rect x={392} y={0} width={352} height={96} rx={16} fill="#1E293B" stroke="#475569" strokeWidth={3} />
            <text x={568} y={40} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={21}>
              TÂM LÝ HIỆN TẠI
            </text>
            <text x={568} y={76} textAnchor="middle" fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={26}>
              CẦU NGUYỆN HỒI GIÁ
            </text>
          </g>
        </g>

        {/* Bear smirking victoriously on right */}
        <BearCharacter
          mood="smirk"
          x={1645}
          y={750}
          scale={1.26}
          tilt={-4}
          facing="left"
          leftHand={{ x: -32, y: 18 }}
          rightHand={{ x: 32, y: 18 }}
          seed={8}
        />

        <Vignette strength={0.28} />
      </svg>
    </CameraRig>
  );
};
