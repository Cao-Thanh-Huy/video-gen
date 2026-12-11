import React from "react";
import { useCurrentFrame } from "remotion";
import { COLORS, STROKE } from "../design/tokens";
import { LightBeams } from "../components/Effects";

/** Shared SVG <defs> included in every scene canvas */
export const StudioDefs: React.FC = () => (
  <defs>
    <radialGradient id="studioVignette" cx="50%" cy="50%" r="72%">
      <stop offset="55%" stopColor="#000000" stopOpacity="0" />
      <stop offset="100%" stopColor="#000000" stopOpacity="0.85" />
    </radialGradient>
    <linearGradient id="cafeSkyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stopColor={COLORS.cafeWindowSkyTop} />
      <stop offset="100%" stopColor={COLORS.cafeWindowSkyBottom} />
    </linearGradient>
    <linearGradient id="stageGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stopColor={COLORS.stageTop} />
      <stop offset="100%" stopColor={COLORS.stageBottom} />
    </linearGradient>
    <linearGradient id="navyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stopColor={COLORS.navyTop} />
      <stop offset="100%" stopColor={COLORS.navyBottom} />
    </linearGradient>
    <linearGradient id="nightWallGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stopColor={COLORS.nightWall} />
      <stop offset="100%" stopColor={COLORS.nightWallDark} />
    </linearGradient>
    <radialGradient id="phoneGlowGrad" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.6" />
      <stop offset="60%" stopColor="#38BDF8" stopOpacity="0.18" />
      <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
    </radialGradient>
  </defs>
);

/** 1. Warm Cafe facing large city window + pendant lamps */
export const CafeWindowBg: React.FC = () => {
  const frame = useCurrentFrame();
  const sway = Math.sin(frame * 0.04) * 1.6;
  return (
    <g>
      {/* Wall base */}
      <rect x={0} y={0} width={1920} height={1080} fill={COLORS.cafeWall} />
      {/* Wainscoting lower wall */}
      <rect x={0} y={660} width={1920} height={420} fill={COLORS.cafeWallDark} />

      {/* Big panoramic cafe window */}
      <rect x={150} y={120} width={1620} height={540} fill="url(#cafeSkyGrad)" stroke={COLORS.ink} strokeWidth={5} />

      {/* Pastel city skyline outside */}
      <g opacity={0.85}>
        <rect x={180} y={240} width={185} height={420} fill={COLORS.cafeBuilding1} stroke="#AE907A" strokeWidth={3} />
        <rect x={410} y={190} width={160} height={470} fill={COLORS.cafeBuilding2} stroke="#9E806A" strokeWidth={3} />
        <rect x={630} y={320} width={210} height={340} fill="#D5BA9F" stroke="#B5987E" strokeWidth={3} />
        <rect x={920} y={210} width={195} height={450} fill={COLORS.cafeBuilding1} stroke="#AE907A" strokeWidth={3} />
        <rect x={1180} y={290} width={175} height={370} fill={COLORS.cafeBuilding2} stroke="#9E806A" strokeWidth={3} />
        <rect x={1420} y={220} width={220} height={440} fill="#D2B59A" stroke="#AE907A" strokeWidth={3} />
        {/* Soft sunlit building windows */}
        {[
          [220, 300], [290, 300], [220, 380], [290, 380],
          [450, 260], [510, 260], [450, 340], [510, 340],
          [960, 270], [1030, 270], [960, 350], [1030, 350],
          [1470, 290], [1545, 290], [1470, 370], [1545, 370],
        ].map(([wx, wy], i) => (
          <rect key={i} x={wx} y={wy} width={38} height={54} rx={4} fill="#F9E8CF" opacity={0.65} />
        ))}
      </g>

      {/* Window mullions & wooden sill */}
      <line x1={690} y1={120} x2={690} y2={660} stroke={COLORS.cafeTrim} strokeWidth={18} />
      <line x1={1230} y1={120} x2={1230} y2={660} stroke={COLORS.cafeTrim} strokeWidth={18} />
      <rect x={140} y={644} width={1640} height={28} rx={4} fill="#C69D76" stroke={COLORS.ink} strokeWidth={4.5} />
      {/* Top ceiling header beam */}
      <rect x={0} y={0} width={1920} height={96} fill={COLORS.cafeTrim} stroke={COLORS.ink} strokeWidth={4.5} />

      {/* Hanging warm pendant lamps */}
      {[420, 960, 1500].map((lx, i) => (
        <g key={i} transform={`translate(${lx}, 96) rotate(${sway * (i === 1 ? -1 : 1)})`}>
          <line x1={0} y1={0} x2={0} y2={122} stroke={COLORS.ink} strokeWidth={4.5} />
          <path d="M -38 148 Q 0 104 38 148 Z" fill="#463327" stroke={COLORS.ink} strokeWidth={4.5} />
          <ellipse cx={0} cy={148} rx={20} ry={8} fill="#FDE68A" />
          {/* Warm downward lamp halo */}
          <polygon points="-24,154 24,154 115,430 -115,430" fill="#FDE68A" opacity={0.07} />
        </g>
      ))}
    </g>
  );
};

/** 2. Reverse-angle Cafe Wall with wooden planks, shelves, and Trader Menu Chalkboard */
export const CafeMenuWallBg: React.FC = () => (
  <g>
    <rect x={0} y={0} width={1920} height={1080} fill="#93653F" />
    {/* Subtle vertical wood paneling */}
    {Array.from({ length: 12 }).map((_, i) => (
      <line key={i} x1={i * 165} y1={0} x2={i * 165} y2={1080} stroke="#7B5231" strokeWidth={3} opacity={0.55} />
    ))}
    <rect x={0} y={760} width={1920} height={320} fill="#7A5231" stroke={COLORS.ink} strokeWidth={4} />

    {/* Chalkboard Menu — Trading Cafe! */}
    <g transform="translate(610, 145)">
      <rect x={0} y={0} width={700} height={310} rx={12} fill={COLORS.chalkBorder} stroke={COLORS.ink} strokeWidth={5.5} />
      <rect x={18} y={18} width={664} height={274} rx={6} fill={COLORS.chalkboard} stroke={COLORS.ink} strokeWidth={3.5} />
      <text
        x={350}
        y={78}
        textAnchor="middle"
        fill={COLORS.goldBright}
        fontFamily='"BeVietnamPro", sans-serif'
        fontWeight={700}
        fontSize={36}
      >
        MENU · CÀ PHÊ TRADER
      </text>
      <line x1={72} y1={98} x2={628} y2={98} stroke="#6B6660" strokeWidth={2.5} strokeDasharray="8 6" />
      {[
        ["Cà phê gồng lỗ", "29k"],
        ["Trà chanh cắt sớm", "25k"],
        ["Hướng dương chờ hồi", "15k"],
      ].map(([item, price], idx) => (
        <g key={idx} transform={`translate(0, ${148 + idx * 52})`}>
          <text x={78} y={0} fill="#F5F0E8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={26}>
            {item}
          </text>
          <line x1={392} y1={-6} x2={548} y2={-6} stroke="#78716C" strokeWidth={2.5} strokeDasharray="4 7" />
          <text x={622} y={0} textAnchor="end" fill="#FDE68A" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={26}>
            {price}
          </text>
        </g>
      ))}
    </g>

    {/* Left wall floating shelf with colored coffee jars */}
    <g transform="translate(135, 360)">
      <rect x={0} y={88} width={285} height={22} rx={6} fill={COLORS.cafeTrim} stroke={COLORS.ink} strokeWidth={4.5} />
      <rect x={26} y={14} width={60} height={74} rx={8} fill="#DF8958" stroke={COLORS.ink} strokeWidth={4} />
      <rect x={108} y={4} width={66} height={84} rx={8} fill="#E6C26E" stroke={COLORS.ink} strokeWidth={4} />
      <rect x={196} y={24} width={58} height={64} rx={8} fill="#7CA784" stroke={COLORS.ink} strokeWidth={4} />
    </g>

    {/* Right wall floating shelf */}
    <g transform="translate(1485, 345)">
      <rect x={0} y={88} width={285} height={22} rx={6} fill={COLORS.cafeTrim} stroke={COLORS.ink} strokeWidth={4.5} />
      <rect x={28} y={22} width={58} height={66} rx={8} fill="#7CA784" stroke={COLORS.ink} strokeWidth={4} />
      <rect x={108} y={8} width={66} height={80} rx={8} fill="#E2A45E" stroke={COLORS.ink} strokeWidth={4} />
      <rect x={196} y={18} width={60} height={70} rx={8} fill="#CF6A57" stroke={COLORS.ink} strokeWidth={4} />
    </g>

    {/* Hanging pendant lamps at top edge */}
    {[350, 960, 1570].map((lx, i) => (
      <g key={i} transform={`translate(${lx}, 0)`}>
        <line x1={0} y1={0} x2={0} y2={88} stroke={COLORS.ink} strokeWidth={4.5} />
        <path d="M -42 114 Q 0 68 42 114 Z" fill="#463327" stroke={COLORS.ink} strokeWidth={4.5} />
        <ellipse cx={0} cy={114} rx={22} ry={8} fill="#FDE68A" />
      </g>
    ))}

    <LightBeams color="#FFECC4" opacity={0.14} />
  </g>
);

/** 3. Top-Down wooden tabletop view */
export const TopDownTableBg: React.FC = () => (
  <g>
    <rect x={0} y={0} width={1920} height={1080} fill="#9C6A40" />
    {/* Wood plank horizontal grooves */}
    {[180, 360, 540, 720, 900].map((y, i) => (
      <line key={i} x1={0} y1={y} x2={1920} y2={y} stroke="#7D522F" strokeWidth={4} opacity={0.6} />
    ))}
    {/* Subtle coffee cup ring stain */}
    <circle cx={1420} cy={760} r={76} fill="none" stroke="#7A502C" strokeWidth={6} opacity={0.35} />
    {/* Top-down corner coaster / stationery */}
    <g transform="translate(80, 820)">
      <rect x={0} y={24} width={190} height={240} rx={12} fill="#363230" stroke={COLORS.ink} strokeWidth={5} />
      <line x1={28} y1={68} x2={156} y2={68} stroke="#D6CEC5" strokeWidth={7} strokeLinecap="round" />
      <line x1={28} y1={104} x2={132} y2={104} stroke="#A3998F" strokeWidth={6} strokeLinecap="round" />
      {/* Cup from top-down */}
      <circle cx={275} cy={160} r={54} fill="#D9AE7E" stroke={COLORS.ink} strokeWidth={5} />
      <circle cx={275} cy={160} r={42} fill="#7B4E2B" />
      <line x1={275} y1={160} x2={314} y2={108} stroke="#DC4C46" strokeWidth={8} strokeLinecap="round" />
    </g>
    <LightBeams color="#FFF3D6" opacity={0.16} />
  </g>
);

/** 4. Deep Purple Stage Spotlight with rotating concentric HUD reticle */
export const PurpleStageBg: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <g>
      <rect x={0} y={0} width={1920} height={1080} fill="url(#stageGrad)" />
      {/* Stage floor horizon */}
      <rect x={0} y={810} width={1920} height={270} fill="#1E1130" stroke="#3D265C" strokeWidth={3} />
      {/* Top-down spotlight cone */}
      <polygon points="810,0 1110,0 1320,900 600,900" fill={COLORS.stageCone} />
      {/* Dashed circular stage floor ring */}
      <ellipse
        cx={960}
        cy={900}
        rx={335}
        ry={58}
        fill="rgba(167, 139, 250, 0.14)"
        stroke="#C4B5FD"
        strokeWidth={4}
        strokeDasharray="16 14"
      />
      {/* Rotating concentric dashed HUD rings behind mascot */}
      <g transform={`translate(960, 485) rotate(${frame * 0.45})`}>
        <circle cx={0} cy={0} r={275} fill="none" stroke="#C4B5FD" strokeWidth={3.5} strokeDasharray="24 18" opacity={0.42} />
      </g>
      <g transform={`translate(960, 485) rotate(${-frame * 0.7})`}>
        <circle cx={0} cy={0} r={218} fill="none" stroke="#DDD6FE" strokeWidth={3} strokeDasharray="10 14" opacity={0.35} />
      </g>
      {/* Floating ambient stars */}
      {[
        [240, 190], [420, 340], [1560, 210], [1710, 410], [310, 620], [1640, 640],
      ].map(([sx, sy], i) => (
        <circle
          key={i}
          cx={sx}
          cy={sy + Math.sin(frame * 0.08 + i) * 8}
          r={4.5}
          fill="#E9D5FF"
          opacity={0.45}
        />
      ))}
    </g>
  );
};

/** 5. Dark Navy Grid + Pulse Radar Infographic Background */
export const NavyRadarBg: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <g>
      <rect x={0} y={0} width={1920} height={1080} fill="url(#navyGrad)" />
      {/* Crisp subtle trading grid */}
      <g stroke="rgba(148, 197, 255, 0.08)" strokeWidth={2}>
        {Array.from({ length: 24 }).map((_, i) => (
          <line key={`v${i}`} x1={i * 80} y1={0} x2={i * 80} y2={1080} />
        ))}
        {Array.from({ length: 14 }).map((_, i) => (
          <line key={`h${i}`} x1={0} y1={i * 80} x2={1920} y2={i * 80} />
        ))}
      </g>
      {/* Concentric radar circles centered at (960, 560) */}
      {[180, 340, 520].map((r, i) => (
        <circle
          key={i}
          cx={960}
          cy={560}
          r={r}
          fill="none"
          stroke={i === 0 ? "rgba(52, 211, 153, 0.35)" : "rgba(251, 191, 36, 0.22)"}
          strokeWidth={3}
        />
      ))}
      {/* Expanding live radar pulse wave */}
      {[0, 1].map((w) => {
        const p = ((frame + w * 45) % 90) / 90;
        return (
          <circle
            key={w}
            cx={960}
            cy={560}
            r={120 + p * 460}
            fill="none"
            stroke={COLORS.bullGreenBright}
            strokeWidth={4}
            opacity={(1 - p) * 0.5}
          />
        );
      })}
    </g>
  );
};

/** 6. Office Background (supports cool daytime or warm golden tone + optional walking silhouette) */
export const OfficeBg: React.FC<{
  warm?: boolean;
  showWalkingCoworker?: boolean;
}> = ({ warm = false, showWalkingCoworker = false }) => {
  const frame = useCurrentFrame();
  const wall = warm ? COLORS.officeWarmWall : COLORS.officeWall;
  const sky = warm ? COLORS.officeWarmSky : COLORS.officeSky;
  const bldg = warm ? "#C2A67C" : COLORS.officeBuilding;
  const floor = warm ? "#CBB28D" : COLORS.officeFloor;
  const walkerX = 1600 - ((frame * 2.4) % 900);

  return (
    <g>
      <rect x={0} y={0} width={1920} height={1080} fill={wall} />
      <rect x={0} y={760} width={1920} height={320} fill={floor} stroke={COLORS.ink} strokeWidth={4} />

      {/* Big frosted glass office window */}
      <rect x={230} y={96} width={1460} height={580} fill={sky} stroke={COLORS.ink} strokeWidth={5} />
      {/* Distant skyscrapers */}
      <g fill={bldg} opacity={0.65}>
        <rect x={290} y={230} width={150} height={446} />
        <rect x={480} y={170} width={175} height={506} />
        <rect x={710} y={290} width={190} height={386} />
        <rect x={1010} y={200} width={180} height={476} />
        <rect x={1250} y={260} width={160} height={416} />
        <rect x={1460} y={190} width={180} height={486} />
      </g>

      {/* Blurred coworker walking behind frosted partition (cool detail from ref 00:45!) */}
      {showWalkingCoworker && (
        <g transform={`translate(${walkerX}, 545)`} opacity={0.28}>
          <rect x={-32} y={-20} width={64} height={115} rx={24} fill="#5B4D44" />
          <circle cx={0} cy={-62} r={38} fill="#5B4D44" />
        </g>
      )}

      {/* Vertical window mullions */}
      {[595, 960, 1325].map((mx, i) => (
        <line key={i} x1={mx} y1={96} x2={mx} y2={676} stroke="#94A3B8" strokeWidth={5} opacity={0.6} />
      ))}

      {/* Minimalist round wall clock */}
      <g transform="translate(960, 178)">
        <circle cx={0} cy={0} r={54} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={5} />
        <line x1={0} y1={0} x2={0} y2={-30} stroke={COLORS.ink} strokeWidth={4.5} strokeLinecap="round" />
        <line x1={0} y1={0} x2={20} y2={14} stroke={COLORS.ink} strokeWidth={4.5} strokeLinecap="round" />
        <circle cx={0} cy={0} r={4.5} fill={COLORS.ink} />
      </g>

      {/* Left office water dispenser */}
      <g transform="translate(108, 490)">
        <rect x={0} y={108} width={104} height={206} rx={8} fill="#F1F5F9" stroke={COLORS.ink} strokeWidth={4.5} />
        <rect x={16} y={142} width={72} height={46} rx={6} fill="#CBD5E1" stroke={COLORS.ink} strokeWidth={3} />
        <circle cx={38} cy={156} r={6} fill={COLORS.bearRed} />
        <circle cx={66} cy={156} r={6} fill={COLORS.skyBlue} />
        {/* Water jug */}
        <path d="M 16 108 L 16 28 Q 16 4 52 4 Q 88 4 88 28 L 88 108 Z" fill="#BAE6FD" stroke={COLORS.ink} strokeWidth={4.5} />
      </g>

      {/* Right filing cabinet */}
      <g transform="translate(1686, 480)">
        <rect x={0} y={0} width={142} height={315} rx={8} fill="#94A3B8" stroke={COLORS.ink} strokeWidth={4.5} />
        {[24, 118, 212].map((dy, i) => (
          <g key={i} transform={`translate(14, ${dy})`}>
            <rect x={0} y={0} width={114} height={78} rx={4} fill="#AEB9C7" stroke={COLORS.ink} strokeWidth={3.5} />
            <rect x={38} y={28} width={38} height={12} rx={4} fill="#475569" />
          </g>
        ))}
      </g>

      {/* Corkboard on far left */}
      <g transform="translate(-18, 210)">
        <rect x={0} y={0} width={168} height={200} rx={8} fill="#C69C6D" stroke={COLORS.ink} strokeWidth={5} />
        <rect x={28} y={28} width={52} height={54} fill={COLORS.stickyYellow} stroke={COLORS.ink} strokeWidth={3} transform="rotate(-6 54 55)" />
        <rect x={92} y={76} width={50} height={56} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3} transform="rotate(5 117 104)" />
      </g>
    </g>
  );
};

/** 7. Dark Moonlit Bedroom Night Scene */
export const BedroomNightBg: React.FC = () => {
  const frame = useCurrentFrame();
  const starPulse = 0.55 + Math.sin(frame * 0.1) * 0.35;
  return (
    <g>
      <rect x={0} y={0} width={1920} height={1080} fill="url(#nightWallGrad)" />
      {/* Subtle floor */}
      <rect x={0} y={840} width={1920} height={240} fill="#141A29" stroke={COLORS.ink} strokeWidth={4} />

      {/* Framed wall painting left */}
      <g transform="translate(185, 225)">
        <rect x={0} y={0} width={210} height={160} rx={6} fill="#364156" stroke={COLORS.ink} strokeWidth={5} />
        <rect x={16} y={16} width={178} height={128} fill="#4B5870" />
        <polygon points="16,144 82,76 142,144" fill="#2A3447" />
        <polygon points="94,144 150,92 194,144" fill="#39465E" />
      </g>

      {/* Moonlit Night Window right */}
      <g transform="translate(1380, 140)">
        <rect x={0} y={0} width={350} height={360} rx={6} fill={COLORS.nightWindow} stroke="#3B465E" strokeWidth={12} />
        <line x1={175} y1={0} x2={175} y2={360} stroke="#3B465E" strokeWidth={10} />
        <line x1={0} y1={180} x2={350} y2={180} stroke="#3B465E" strokeWidth={10} />
        {/* Full glowing moon */}
        <circle cx={268} cy={92} r={42} fill={COLORS.moonYellow} />
        <circle cx={268} cy={92} r={62} fill={COLORS.moonYellow} opacity={0.14} />
        {/* Twinkling stars */}
        {[
          [56, 62], [116, 118], [84, 240], [244, 250], [308, 294],
        ].map(([sx, sy], i) => (
          <circle key={i} cx={sx} cy={sy} r={4.5} fill="#FEF08A" opacity={starPulse} />
        ))}
        {/* Side curtains */}
        <path d="M -28 -18 L 62 -18 Q 38 190 54 396 L -28 396 Z" fill="#2F3B54" stroke={COLORS.ink} strokeWidth={4.5} />
        <path d="M 378 -18 L 288 -18 Q 312 190 296 396 L 378 396 Z" fill="#2F3B54" stroke={COLORS.ink} strokeWidth={4.5} />
      </g>

      {/* Bedside nightstand right */}
      <g transform="translate(1485, 690)">
        <rect x={0} y={0} width={220} height={190} rx={8} fill="#463529" stroke={COLORS.ink} strokeWidth={5} />
        <rect x={22} y={24} width={176} height={62} rx={4} fill="#5A4536" stroke={COLORS.ink} strokeWidth={3.5} />
        <circle cx={110} cy={55} r={8} fill="#CBD5E1" />
      </g>
    </g>
  );
};

/** 8. Warm Vietnamese Dining Room (standing fan, red calendar "15", wall clock, cabinet) */
export const DiningRoomBg: React.FC = () => {
  const frame = useCurrentFrame();
  const bladeRot = frame * 18;
  return (
    <g>
      <rect x={0} y={0} width={1920} height={1080} fill={COLORS.diningWall} />
      <rect x={0} y={760} width={1920} height={320} fill={COLORS.diningFloor} stroke={COLORS.ink} strokeWidth={4} />

      {/* Classic barred Vietnamese window left */}
      <g transform="translate(245, 220)">
        <rect x={0} y={0} width={250} height={295} rx={6} fill="#F5ECD7" stroke="#A68B60" strokeWidth={12} />
        {[83, 166].map((x, i) => (
          <line key={i} x1={x} y1={0} x2={x} y2={295} stroke="#A68B60" strokeWidth={7} />
        ))}
        {[98, 196].map((y, i) => (
          <line key={i} x1={0} y1={y} x2={250} y2={y} stroke="#A68B60" strokeWidth={7} />
        ))}
      </g>

      {/* Traditional back sideboard cabinet + mirror/frame */}
      <g transform="translate(650, 195)">
        <rect x={68} y={0} width={454} height={210} rx={8} fill="#A37A50" stroke={COLORS.ink} strokeWidth={5} />
        <rect x={92} y={22} width={406} height={166} fill="#C59F72" stroke={COLORS.ink} strokeWidth={3.5} />
        {/* Lower cabinet */}
        <rect x={0} y={272} width={590} height={285} rx={8} fill={COLORS.diningCabinet} stroke={COLORS.ink} strokeWidth={5} />
        <line x1={295} y1={272} x2={295} y2={557} stroke={COLORS.ink} strokeWidth={4} />
        {/* Decorative ceramic jar & bowls on shelf */}
        <rect x={105} y={226} width={56} height={46} rx={10} fill="#D98A4E" stroke={COLORS.ink} strokeWidth={4} />
        <rect x={435} y={214} width={64} height={58} rx={12} fill="#C2594B" stroke={COLORS.ink} strokeWidth={4} />
      </g>

      {/* Iconic Red Vietnamese Tear-off Wall Calendar ("15") */}
      <g transform="translate(1350, 210)">
        <rect x={0} y={0} width={118} height={154} rx={8} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={4.5} />
        <rect x={0} y={0} width={118} height={46} rx={6} fill={COLORS.diningCalendarRed} stroke={COLORS.ink} strokeWidth={4.5} />
        <text x={59} y={118} textAnchor="middle" fill={COLORS.diningCalendarRed} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={58}>
          15
        </text>
      </g>

      {/* Wall clock */}
      <g transform="translate(1610, 275)">
        <circle cx={0} cy={0} r={54} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={5} />
        <line x1={0} y1={0} x2={0} y2={-30} stroke={COLORS.ink} strokeWidth={4.5} strokeLinecap="round" />
        <line x1={0} y1={0} x2={22} y2={8} stroke={COLORS.ink} strokeWidth={4.5} strokeLinecap="round" />
      </g>

      {/* Standing Electric Fan on far left with spinning blades! */}
      <g transform="translate(148, 560)">
        <ellipse cx={0} cy={272} rx={72} ry={16} fill="#94A3B8" stroke={COLORS.ink} strokeWidth={4.5} />
        <rect x={-12} y={70} width={24} height={200} fill="#CBD5E1" stroke={COLORS.ink} strokeWidth={4.5} />
        <circle cx={0} cy={0} r={88} fill="rgba(226, 232, 240, 0.45)" stroke={COLORS.ink} strokeWidth={5} />
        {/* Spinning fan blades */}
        <g transform={`rotate(${bladeRot})`}>
          {[0, 120, 240].map((a) => (
            <ellipse key={a} cx={0} cy={-38} rx={22} ry={38} fill="#7DA0B8" opacity={0.85} transform={`rotate(${a})`} />
          ))}
        </g>
        <circle cx={0} cy={0} r={18} fill="#E2E8F0" stroke={COLORS.ink} strokeWidth={4} />
      </g>

      <LightBeams color="#FFF5D6" opacity={0.14} />
    </g>
  );
};
