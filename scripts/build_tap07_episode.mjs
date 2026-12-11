import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'c:\\Users\\os\\Documents\\VideoGen';
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'ledger-100.json'), 'utf8'));
const trades = ledger.trades;
const byNo = n => trades.find(t => Number(t.tradeNo) === n);

const t27 = byNo(27);
const t28 = byNo(28);
const t29 = byNo(29);
const t30 = byNo(30);
const t31 = byNo(31);

const eqSeries = [
  Number(ledger.initialBalance || 1000.02),
  ...trades.map(t => Number(t.balanceAfter))
];
const eqResults = trades.map(t => (Number(t.netProfit) >= 0 ? 'W' : 'L'));

const episode = {
  version: 1,
  title: 'Bão FOMC Quét Vàng, Crypto Gánh R · Mốc 031/100',
  publishTitle: 'Tập 7 | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: Bão FOMC Quét Vàng, Crypto Gánh R (-$42.85)',
  publishDescription:
    'Tập 7 (Mốc 031/100): Fed nâng lãi suất lên 4.25% cùng Dot Plot 2027 diều hâu đẩy Vàng giật 2 đầu hơn 130 giá — Crypto ăn +2.54R ETH và +1.17R BTC giúp tổng R cụm dương +1.97R dù Vàng quét cắt lỗ.\n' +
    'Kết quả Tập 7 (#027-#031): -$42.85 (+1.97R) | Lũy kế 031/100: -$115.57 (-3.74R, Winrate 38.7%) | Số dư: $884.45.\n\n' +
    'Theo dõi & sao chép giao dịch trực tiếp trên XM Copy Trading: https://social.tp-redirect.com/s/YleLoAjg\n\n' +
    'Lưu ý: Đây là nhật ký kiểm chứng chiến lược giao dịch cá nhân trên MT5, không phải lời khuyên đầu tư tài chính.\n\n' +
    '#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #FOMC #trending',
  telegramChannelUrl: 'https://social.tp-redirect.com/s/YleLoAjg',
  hashtags: [
    '#MT5',
    '#PhanTichKyThuat',
    '#HanhTrinh100Lenh',
    '#FOMC',
    '#trending'
  ],
  template: 'trade-batch',
  ratio: '4:5',
  fps: 30,
  zoomOutAtEnd: false,
  theme: 'midnight-capital',
  visualStyle: {
    hud: true,
    captionsOverlay: 'karaoke',
    vfx: true,
    wobble: true
  },
  hand: {
    style: 'illustrated',
    scale: 0.92,
    parkOffscreen: true
  },
  voice: {
    provider: 'vieneu',
    voiceId: 'Hải Đăng',
    lead: 0.15,
    tail: 1.05
  },
  bgm: {
    preset: 'B8',
    gain: 0.28,
    ducking: true
  },
  thumbnail: {
    episodeNo: 7,
    badge: 'HÀNH TRÌNH 100 LỆNH · VỐN $1,000',
    newsTag: 'BREAKING NEWS',
    newsHeadline: 'FED TĂNG LÃI SUẤT 4.25%',
    newsSub: 'Dot Plot 4.6% · Vàng Giật 136 Giá',
    heroTop: 'BÃO TIN FOMC',
    heroMain: 'VÀNG XẢ -100 GIÁ!',
    subBanner: 'CRYPTO +3.71R · VỐN $884.45',
    pnlText: '(-$42.85)',
    line1: 'BÃO FOMC QUÉT VÀNG · CRYPTO GÁNH R',
    line2: '(-$42.85)',
    heroBgPath: 'images/thumb-hero-bg.png',
    overlayRobot: false,
    heroTradeNo: 31,
    terminalTrades: [
      {
        tradeNo: 27,
        symbol: 'US500Cash',
        displaySymbol: 'US500',
        side: 'BUY',
        volume: 0.1,
        digits: 2,
        entryPrice: t27.entryPrice,
        sl: t27.sl,
        netProfit: t27.netProfit,
        balanceAfter: t27.balanceAfter,
        rMultiple: t27.rMultiple
      },
      {
        tradeNo: 28,
        symbol: 'ETHUSD',
        side: 'SELL',
        volume: 0.05,
        digits: 2,
        entryPrice: t28.entryPrice,
        sl: t28.sl,
        netProfit: t28.netProfit,
        balanceAfter: t28.balanceAfter,
        rMultiple: t28.rMultiple
      },
      {
        tradeNo: 29,
        symbol: 'BTCUSD',
        side: 'BUY',
        volume: 0.01,
        digits: 2,
        entryPrice: t29.entryPrice,
        sl: t29.sl,
        netProfit: t29.netProfit,
        balanceAfter: t29.balanceAfter,
        rMultiple: t29.rMultiple
      },
      {
        tradeNo: 30,
        symbol: 'USDJPY',
        side: 'BUY',
        volume: 0.04,
        digits: 3,
        entryPrice: t30.entryPrice,
        sl: t30.sl,
        netProfit: t30.netProfit,
        balanceAfter: t30.balanceAfter,
        rMultiple: t30.rMultiple
      },
      {
        tradeNo: 31,
        symbol: 'GOLDmicro',
        displaySymbol: 'GOLD',
        side: 'BUY',
        volume: t31.volume,
        digits: 2,
        entryPrice: t31.entryPrice,
        sl: t31.sl,
        slText: 'SL 3772.9',
        netProfit: t31.netProfit,
        balanceAfter: t31.balanceAfter,
        rMultiple: t31.rMultiple
      }
    ]
  },
  seriesMeta: {
    tradeNumbers: [27, 28, 29, 30, 31],
    ledgerPath: path.join(ROOT, 'data', 'ledger-100.json'),
    progressLabel: '031/100'
  },
  zones: [
    {
      id: 'zone-1-hook',
      layout: 'cold-open',
      kicker: 'TẬP 07 · BÃO TIN FOMC · 5 LỆNH THẬT MT5',
      heading: 'FED TĂNG LÃI SUẤT · VÀNG GIẬT HAI ĐẦU!',
      accent: 'red',
      image: '@assets/illustrations/trading/wick-sweep-lens.png',
      coldOpen: {
        badge: 'BÃO FOMC 4.25% · TREND FOLLOWING · VỐN $1,000',
        headline: 'FED TĂNG LÃI SUẤT · VÀNG GIẬT HAI ĐẦU!',
        question: 'Crypto bùng nổ còn Vàng dính bão lãi suất — 5 lệnh thật Tập 7 kết thúc ra sao?',
        flashTradeNo: 31,
        darkMode: true
      },
      midnight: {
        kicker: 'TẬP 07 · BÃO TIN FOMC · VỐN $1,000',
        headlineParts: ['Fed nâng lãi suất 4,25%, ', 'Vàng giật hai đầu!'],
        hook: {
          bgImage: 'images/thumb-hero-bg.png',
          newsAccent: 'red',
          streakItems: [
            { no: '#027', sym: 'US500', pnl: '-$1.34' },
            { no: '#028', sym: 'ETH', pnl: '+$8.35' },
            { no: '#029', sym: 'BTC', pnl: '+$7.74' },
            { no: '#030', sym: 'JPY', pnl: '-$2.53' },
            { no: '#031', sym: 'GOLD', pnl: '???' }
          ]
        },
        story: {
          beats: [
            {
              atSec: 0,
              line1: 'Fed nâng lãi suất 4,25%,',
              line2: 'Vàng giật hai đầu!',
              accent: 'red',
              mood: 'red'
            }
          ],
          heroTag: 'BREAKING · FOMC TĂNG +0.25% · DOT PLOT 4.6%',
          heroTitle: 'Vàng giật hơn 130 giá!',
          heroSub: 'Crypto bùng nổ +3,71R · Vàng dính bão lãi suất',
          heroSubTone: 'gold',
          hpLabel: 'TÀI KHOẢN MT5',
          hpValue: '$927 → ???',
          hpPct: 92.7
        }
      },
      narration: [
        'Vừa gỡ gần 90$ ở tập trước, đêm qua cục dự trữ liên bang Mỹ bất ngờ tung đòn diều hâu đẩy Vàng giật hơn 130 giá.',
        'Khi Crypto bùng nổ còn Vàng dính bão lãi suất, 5 lệnh thật của tập 7 đã kết thúc ra sao?'
      ],
      callout: {
        text: 'Fed nâng lãi suất 4.25% cùng Dot Plot 2027 diều hâu thổi bão Vàng hơn 130 giá.',
        kind: 'note',
        accent: 'red'
      }
    },
    {
      id: 'zone-2-trade-028-eth',
      layout: 'chart-focus',
      kicker: 'LỆNH #028 · ETHUSD SELL H8',
      heading: 'GỒNG KỶ LUẬT 5 NGÀY · CHỐT +2,54R (+8,35$)',
      accent: 'green',
      image: 'images/trade-wave-028.png',
      tradeData: t28,
      midnight: {
        kicker: 'LỆNH #028 · ETHUSD SELL H8',
        headlineParts: ['Gồng kỷ luật 5 ngày ', 'chốt gọn +8,35$'],
        story: {
          chartFromSec: 0.25,
          hitLocalSec: 16.64,
          hpStartSec: 15.00,
          hpLiveLabel: 'VỐN MT5 ĐANG TĂNG',
          hpHitLabel: 'VỐN MT5 PHỤC HỒI',
          beats: [
            {
              atSec: 0,
              line1: 'Lệnh #28 bán ETH',
              line2: 'thử thách suốt 5 ngày',
              subLine: 'Sau lệnh #27 US500 thoát sớm -1,34$, ETH mở màn cú lội dòng.',
              accent: 'gold',
              mood: 'gold',
              stageTag: '#28 · ETH H8',
              stageTagTone: 'gold',
              focusFrom: 0,
              showHpBar: false
            },
            {
              atSec: 8.66,
              line1: 'Giá ép sát cắt lỗ',
              line2: 'chỉ còn đúng 15 giá!',
              accent: 'red',
              mood: 'red',
              stageTag: '#28 · GIỮ KỶ LUẬT',
              stageTagTone: 'gold',
              focusFrom: 2,
              showHpBar: false
            },
            {
              atSec: 16.58,
              line1: 'ETH rơi sâu 370 giá',
              line2: 'chốt lời +8,35$ (+2,54R)',
              accent: 'green',
              mood: 'green',
              stageTag: '#28 · +2.54R',
              stageTagTone: 'green',
              focusFrom: 6,
              showHpBar: true
            }
          ],
          lines: [
            { price: t28.sl, tone: 'red', dashed: true, leftLabel: 'SL 1.679$', atSec: 0.2, dimAfterSec: 16.64 },
            { price: t28.entryPrice, tone: 'gold', dashed: true, rightLabel: 'SELL 1.613$', atSec: 0.2, dimAfterSec: 16.64 },
            { price: t28.exitPrice, tone: 'green', dashed: true, leftLabel: 'EXIT 1.444$', atSec: 16.45 }
          ],
          pills: [
            {
              idx: 2,
              anchor: 'high',
              text: 'Cách SL chỉ 15 giá!',
              dy: 112,
              align: 'right',
              bg: '#F44E6B',
              fg: '#F5F7FA',
              w: 286,
              atSec: 9.25,
              hideAfterSec: 16.58
            },
            {
              idx: 7,
              anchor: 'low',
              text: 'rơi -370 giá · +8,35$',
              dy: -165,
              align: 'right',
              bg: '#2DD4A0',
              fg: '#07090D',
              w: 326,
              atSec: 16.64
            }
          ]
        }
      },
      narration: [
        'Mở màn tập 7, sau khi lệnh #27 mua chỉ số Mỹ chủ động thoát sớm âm nhẹ 1,34$, tâm điểm đầu tuần dồn vào lệnh #28 bán ETH.',
        'Có lúc giá ép lên sát cắt lỗ chỉ còn 15 giá, nhưng mình vẫn giữ nguyên kỷ luật suốt gần năm ngày.',
        'Cuối cùng, ETH rơi sâu 370 giá, mình *chốt lời* gọn 8,35$, đạt dương 2,54R và gỡ sạch hai lệnh thua ở tập 6!'
      ],
      badge: { text: '+$8.35 (+2.54R)', color: 'green', style: 'circle' },
      callout: { text: 'Giữ vững kỷ luật 5 ngày trên ETHUSD H8, chốt +$8.35 (+2.54R).', kind: 'note', accent: 'green' },
      sfx: { kind: 'tp-kaching', matchPhrase: 'chốt lời', gain: 0.6 }
    },
    {
      id: 'zone-3-trade-029-btc',
      layout: 'chart-focus',
      kicker: 'LỆNH #029 · BTCUSD BUY M15',
      heading: 'BITCOIN VƯỢT MỐC 50.000$ · CHỐT +7,74$',
      accent: 'green',
      image: 'images/trade-wave-029.png',
      tradeData: t29,
      midnight: {
        kicker: 'LỆNH #029 · BTCUSD BUY M15',
        headlineParts: ['Bitcoin vượt 50.000$ ', 'chốt lời +7,74$'],
        story: {
          chartFromSec: 0.25,
          hitLocalSec: 12.28,
          hpStartSec: 10.05,
          hpLiveLabel: 'VỐN MT5 LÊN ĐỈNH MỚI',
          hpHitLabel: 'ĐỈNH PHỤC HỒI MT5',
          beats: [
            {
              atSec: 0,
              line1: 'Lệnh #29 mua Bitcoin',
              line2: 'quanh vùng 49.460$',
              subLine: 'Tin quỹ hưu trí Mỹ mở cửa Crypto kích hoạt lực mua mạnh.',
              accent: 'gold',
              mood: 'gold',
              stageTag: '#29 · BTC M15',
              stageTagTone: 'gold',
              focusFrom: 0,
              showHpBar: false
            },
            {
              atSec: 12.22,
              line1: 'Phá thẳng mốc 50.000$',
              line2: 'chốt lời thêm +7,74$!',
              accent: 'green',
              mood: 'green',
              stageTag: '#29 · +1.17R',
              stageTagTone: 'green',
              focusFrom: 7,
              showHpBar: true
            }
          ],
          lines: [
            { price: t29.sl, tone: 'red', dashed: true, leftLabel: 'SL 48.798$', atSec: 0.2, dimAfterSec: 12.28 },
            { price: t29.entryPrice, tone: 'gold', dashed: true, leftLabel: 'BUY 49.462$', atSec: 0.2, dimAfterSec: 12.28 },
            { price: t29.exitPrice, tone: 'green', dashed: true, leftLabel: 'EXIT 50.236$', atSec: 12.08 }
          ],
          pills: [
            {
              idx: 1,
              anchor: 'low',
              text: 'Mua quanh 49.460$',
              dy: -145,
              align: 'right',
              bg: '#E5C16B',
              fg: '#07090D',
              w: 290,
              atSec: 6.20,
              hideAfterSec: 12.22
            },
            {
              idx: 8,
              anchor: 'high',
              text: 'vượt 50.000$ · +7,74$',
              dy: -72,
              align: 'left',
              bg: '#2DD4A0',
              fg: '#07090D',
              w: 326,
              atSec: 12.28
            }
          ]
        }
      },
      narration: [
        'Đà hưng phấn tiếp nối sang lệnh #29, khi tin Mỹ mở rộng cửa cho quỹ hưu trí tiếp cận Crypto.',
        'Mình bắt nhịp mua Bitcoin quanh vùng 49.460$, chỉ trong hai tiếng giá phá thẳng mốc 50.000$.',
        'Lệnh này *chốt lời* thêm 7,74$, kéo tài khoản lên đỉnh hồi phục 942,05$.'
      ],
      badge: { text: '+$7.74 (+1.17R)', color: 'green', style: 'circle' },
      callout: { text: 'Bitcoin vượt mốc $50,000 sau 2 giờ, chốt +$7.74 đẩy vốn lên $942.05.', kind: 'note', accent: 'green' },
      sfx: { kind: 'tp-kaching', matchPhrase: 'chốt lời', gain: 0.6 }
    },
    {
      id: 'zone-4-trade-030-jpy',
      layout: 'chart-focus',
      kicker: 'ĐÊM FOMC 9/12 · LỆNH #030 USDJPY BUY H1',
      heading: 'FED TĂNG LÃI SUẤT · THOÁT SỚM -2,53$',
      accent: 'amber',
      image: 'images/trade-wave-030.png',
      tradeData: t30,
      midnight: {
        kicker: 'ĐÊM FOMC 9/12 · LỆNH #030 USDJPY BUY H1',
        headlineParts: ['Fed tăng lãi suất 4,25% ', 'thoát sớm -2,53$'],
        story: {
          chartFromSec: 0.25,
          hitLocalSec: 16.39,
          hpStartSec: 14.50,
          hpLiveLabel: 'VỐN MT5 ĐÊM FOMC',
          hpHitLabel: 'GIẢM THIỆT HẠI ĐÊM TIN',
          beats: [
            {
              atSec: 0,
              line1: 'Fed nâng lãi suất 4,25%',
              line2: 'dự báo tăng tiếp 2027!',
              subLine: 'Dot Plot 4,6% gây sốc — thị trường tiền tệ giật cực gắt.',
              accent: 'red',
              mood: 'red',
              stageTag: 'BREAKING · FOMC',
              stageTagTone: 'red',
              focusFrom: 0,
              showHpBar: false
            },
            {
              atSec: 10.35,
              line1: 'Lệnh #30 mua USDJPY',
              line2: 'quét râu cách SL 3 pip!',
              accent: 'gold',
              mood: 'red',
              stageTag: '#30 · USDJPY H1',
              stageTagTone: 'gold',
              focusFrom: 12,
              showHpBar: false
            },
            {
              atSec: 16.35,
              line1: 'Chủ động thoát sớm',
              line2: 'giữ lỗ nhẹ chỉ -2,53$',
              accent: 'gold',
              mood: 'gold',
              stageTag: '#30 · -0.44R',
              stageTagTone: 'gold',
              focusFrom: 12,
              showHpBar: true
            }
          ],
          lines: [
            { price: t30.entryPrice, tone: 'gold', dashed: true, leftLabel: 'BUY 161.258', atSec: 0.2, dimAfterSec: 16.39 },
            { price: t30.sl, tone: 'red', dashed: true, leftLabel: 'SL 161.024', atSec: 0.2 }
          ],
          pills: [
            {
              idx: 13,
              anchor: 'low',
              text: 'Cách SL đúng 3 pip!',
              dy: -195,
              align: 'left',
              bg: '#F44E6B',
              fg: '#F5F7FA',
              w: 286,
              atSec: 12.40,
              hideAfterSec: 16.35
            },
            {
              idx: 14,
              anchor: 'close',
              text: 'thoát sớm · -2,53$',
              dy: -160,
              align: 'left',
              bg: '#E5C16B',
              fg: '#07090D',
              w: 284,
              atSec: 16.39
            }
          ]
        }
      },
      narration: [
        'Nhưng bước ngoặt ập tới đêm mùng 9 tháng 12, khi Fed tăng lãi suất thêm 0,25%, lên mức 4,25% và báo hiệu còn tăng tiếp trong năm 2027.',
        'Lệnh #30, vị thế mua USDJPY bị giật râu sát cắt lỗ chỉ đúng 3 pip.',
        'Nhận thấy lực mua suy yếu, mình chủ động thoát sớm, giữ thiệt hại chỉ âm 2,53$.'
      ],
      badge: { text: '-$2.53 (-0.44R)', color: 'red', style: 'circle' },
      callout: { text: 'USDJPY giật râu sát SL 3 pip đêm FOMC, chủ động thoát sớm -$2.53.', kind: 'note', accent: 'amber' },
      sfx: { kind: 'sl-shield', matchPhrase: 'thoát sớm', gain: 0.42 }
    },
    {
      id: 'zone-5-trade-031-gold',
      layout: 'chart-focus',
      kicker: 'LỆNH #031 · GOLD BUY M30 · BÃO FOMC',
      heading: 'VÀNG GIẬT 136 GIÁ RỒI XẢ -100 GIÁ!',
      accent: 'red',
      image: 'images/trade-wave-031.png',
      tradeData: t31,
      midnight: {
        kicker: 'LỆNH #031 · GOLD BUY M30 · BÃO FOMC',
        headlineParts: ['Vàng giật 136 giá ', 'rồi xả -100 giá!'],
        story: {
          chartFromSec: 0.25,
          hitLocalSec: 18.67,
          hpStartSec: 16.65,
          hpLiveLabel: 'VỐN MT5 DÍNH BÃO',
          hpHitLabel: 'CHẠM NGƯỠNG CẮT LỖ',
          beats: [
            {
              atSec: 0,
              line1: 'Lệnh #31 mua Vàng',
              line2: 'quanh trung bình 3.818$',
              subLine: 'Cơn bão thật sự đổ ập lên biểu đồ Vàng ngay đêm lãi suất.',
              accent: 'gold',
              mood: 'gold',
              stageTag: '#31 · GOLD M30',
              stageTagTone: 'gold',
              focusFrom: 0,
              showHpBar: false
            },
            {
              atSec: 6.09,
              line1: 'Rơi -68 giá rồi dựng +136 giá',
              line2: 'vọt thẳng lên đỉnh 3.853$!',
              accent: 'gold',
              mood: 'gold',
              stageTag: '#31 · BIÊN ĐỘ 136 GIÁ',
              stageTagTone: 'gold',
              focusFrom: 4,
              showHpBar: false
            },
            {
              atSec: 18.62,
              line1: 'Trước thềm CPI xả -100 giá',
              line2: 'quét cắt lỗ -55,07$',
              accent: 'red',
              mood: 'red',
              stageTag: '#31 · -1.10R',
              stageTagTone: 'red',
              focusFrom: 13,
              showHpBar: true
            }
          ],
          lines: [
            { price: t31.entryPrice, tone: 'gold', dashed: true, leftLabel: 'AVG 3.818$', atSec: 0.2, dimAfterSec: 18.67 },
            { price: t31.sl, tone: 'red', dashed: true, leftLabel: 'SL 3.773$', atSec: 17.95 }
          ],
          pills: [
            {
              idx: 4,
              anchor: 'low',
              text: 'FOMC rơi -68 giá',
              dy: -120,
              align: 'right',
              bg: '#F44E6B',
              fg: '#F5F7FA',
              w: 270,
              atSec: 7.40,
              hideAfterSec: 10.45
            },
            {
              idx: 8,
              anchor: 'high',
              text: 'Giật +136 giá · 3.853$',
              dy: 68,
              align: 'right',
              bg: '#E5C16B',
              fg: '#07090D',
              w: 334,
              atSec: 10.50,
              hideAfterSec: 18.60
            },
            {
              idx: 15,
              anchor: 'low',
              text: 'xả -100 giá · -55,07$',
              dy: -165,
              align: 'left',
              bg: '#F44E6B',
              fg: '#F5F7FA',
              w: 326,
              atSec: 18.67
            }
          ]
        }
      },
      narration: [
        'Cơn bão thật sự đổ ập lên lệnh #31, vị thế mua Vàng quanh mức giá trung bình 3.818$.',
        'Ngay đêm tin lãi suất, Vàng rơi sốc 68 giá về 3.717$, rồi dựng ngược 136 giá lên đỉnh 3.853$.',
        'Nhưng sát thềm tin lạm phát CPI Mỹ sáng nay, Vàng bất ngờ xả thẳng 100 giá, quét *cắt lỗ* cứng âm 55,07$.'
      ],
      badge: { text: '-$55.07 (-1.10R)', color: 'red', style: 'circle' },
      callout: { text: 'Vàng giật biên độ 136 giá rồi xả -100 giá chạm ngưỡng cắt lỗ -$55.07.', kind: 'note', accent: 'red' },
      sfx: { kind: 'sl-shield', matchPhrase: 'cắt lỗ', gain: 0.6 }
    },
    {
      id: 'zone-last-equity',
      layout: 'equity-scoreboard',
      kicker: 'TỔNG KẾT TẬP 07 · MỐC 031 / 100 LỆNH MT5',
      heading: 'TẬP 7 ÂM -$42.85 · TỔNG R VẪN DƯƠNG +1.97R',
      accent: 'amber',
      image: 'images/equity-100.png',
      equityData: {
        initialBalance: Number(ledger.initialBalance || 1000.02),
        targetTrades: 100,
        series: eqSeries,
        results: eqResults,
        winRatePct: ledger.stats.winRatePct,
        totalR: ledger.stats.totalR,
        maxDdPct: ledger.stats.maxDrawdownPct
      },
      midnight: {
        kicker: 'TỔNG KẾT TẬP 07 · MỐC 031 / 100 LỆNH MT5',
        headlineParts: ['Khép lại Tập 7 ', 'tiền âm nhưng R dương!'],
        episodeNet: -42.85,
        story: {
          endPillTone: 'red',
          endPillText: 'Số dư $884,45',
          phase2AtSec: 22.20,
          focusBAtSec: 26.95,
          ctaAtSec: 29.45,
          optionA: 'Đứng ngoài tắt bảng chờ qua bão',
          optionB: 'Giữ kỷ luật chấp nhận rủi ro cứng',
          ctaBar: 'Theo dõi kênh  ·  Copy Trade XM ở phần mô tả',
          beats: [
            {
              atSec: 0,
              line1: 'Khép lại Tập 7 (-42,85$)',
              line2: 'tổng R vẫn dương +1,97R!',
              accent: 'gold',
              mood: 'gold'
            },
            {
              atSec: 18.65,
              line1: 'Cân bằng mức rủi ro',
              line2: 'quan trọng ngang điểm vào lệnh',
              accent: 'gold',
              mood: 'gold'
            },
            {
              atSec: 22.20,
              line1: 'Gặp đêm bão lãi suất',
              line2: 'bạn chọn A hay B?',
              subLine: 'Crypto gánh +3,71R nhưng lệch cỡ rủi ro vẫn kéo lùi số dư.',
              accent: 'gold',
              mood: 'gold'
            }
          ]
        }
      },
      narration: [
        'Khép lại tập 7 ở mốc 31 trên 100 lệnh, cả cụm âm 42,85$.',
        'Số dư lùi về 884,45$ với tỷ lệ thắng đạt 38,7%.',
        'Điều đáng suy ngẫm là tổng hệ số R của tập này vẫn dương 1,97R, nhưng vì rủi ro lệnh Vàng lớn hơn Crypto nên tiền vẫn bị kéo lùi.',
        'Cân bằng mức rủi ro giữa các sản phẩm quan trọng không kém gì điểm vào lệnh.',
        'Gặp đêm bão tin lãi suất giật mạnh như vậy, bạn chọn A: đứng ngoài tắt bảng chờ qua bão, hay B: giữ kỷ luật chấp nhận rủi ro cứng?',
        'Bình luận A hoặc B bên dưới, theo dõi mình trên kênh và qua Copy Trade XM ở phần mô tả nhé!'
      ],
      badge: { text: 'SỐ DƯ $884.45', color: 'amber', style: 'underline' },
      notes: ['Tập 7 -$42.85 (+1.97R) · Winrate 38.7%'],
      cta: {
        title: 'Theo dõi hành trình tới lệnh #100',
        subtext: 'Minh bạch 100% lệnh thật MT5',
        buttonText: 'Theo dõi kênh',
        accent: 'amber'
      }
    }
  ]
};

const outPath = path.join(ROOT, 'projects', 'tap-07-bao-fomc-quet-vang-4x5', 'episode.json');
fs.writeFileSync(outPath, JSON.stringify(episode, null, 2) + '\n', 'utf8');
console.log('WROTE:', outPath, 'publishTitleLen:', episode.publishTitle.length, 'seriesLen:', eqSeries.length);
