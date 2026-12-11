import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'c:\\Users\\os\\Documents\\VideoGen';
const SLUG = 'tap-08-tam-ly-sau-lenh-thua-lon-4x5';
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'ledger-100.json'), 'utf8'));
const trades = ledger.trades;
const byNo = n => trades.find(t => Number(t.tradeNo) === n);

const t25 = byNo(25);
const t30 = byNo(30);
const t31 = byNo(31);
const t32 = byNo(32);

const eqSeries = [
  Number(ledger.initialBalance || 1000.02),
  ...trades.map(t => Number(t.balanceAfter))
];
const eqResults = trades.map(t => (Number(t.netProfit) >= 0 ? 'W' : 'L'));

const episode = {
  version: 1,
  title: '2 Bẫy Tâm Lý Sau Lệnh Thua Lớn · Mốc 032/100',
  publishTitle: 'Tập 8 | Hành Trình 100 Lệnh Thực Chiến MT5 Vốn $1,000: 2 Bẫy Tâm Lý Sau Cú Cắt Lỗ Nặng (+$8.87)',
  publishDescription:
    'Tập 8 (Mốc 032/100): Vừa trải qua cú cắt lỗ nặng -$55.07 ở Tập 7, tín hiệu tiếp theo lại rơi đúng cặp USDJPY đã thua 6 lệnh liên tiếp — cách vượt qua bẫy sợ hãi né lệnh và bẫy tăng lot gỡ gạc để giữ kỷ luật 0.03 lot chốt +$8.87 (+1.13R).\n' +
    'Kết quả Tập 8 (#032): +$8.87 (+1.13R) | Lũy kế 032/100: -$106.70 (-2.61R, Winrate 40.6%) | Số dư: $893.32.\n\n' +
    'Theo dõi & sao chép giao dịch trực tiếp trên XM Copy Trading: https://social.tp-redirect.com/s/YleLoAjg\n\n' +
    'Lưu ý: Đây là nhật ký kiểm chứng chiến lược giao dịch cá nhân trên MT5, không phải lời khuyên đầu tư tài chính.\n\n' +
    '#MT5 #PhanTichKyThuat #HanhTrinh100Lenh #TamLyGiaoDich #trending',
  telegramChannelUrl: 'https://social.tp-redirect.com/s/YleLoAjg',
  hashtags: [
    '#MT5',
    '#PhanTichKyThuat',
    '#HanhTrinh100Lenh',
    '#TamLyGiaoDich',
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
    preset: 'B1',
    gain: 0.28,
    ducking: true
  },
  thumbnail: {
    episodeNo: 8,
    badge: 'HÀNH TRÌNH 100 LỆNH · VỐN $1,000',
    newsTag: 'TÂM LÝ TRADING',
    newsHeadline: 'THUA 6 LỆNH LIỀN',
    newsSub: 'Sau Cú Cắt Lỗ -$55 · Giữ Vững Kỷ Luật',
    heroTop: '2 BẪY TÂM LÝ',
    heroMain: 'SAU LỆNH THUA LỚN',
    subBanner: 'PHÁ CHUỖI ĐỎ USDJPY · WINRATE 40.6%',
    pnlText: '(+$8.87)',
    line1: '2 BẪY TÂM LÝ SAU LỆNH THUA LỚN',
    line2: '(+$8.87)',
    heroBgPath: 'images/thumb-hero-bg.png',
    overlayRobot: false,
    heroTradeNo: 32,
    terminalStartBal: 884.45,
    terminalNet: 8.87,
    terminalTrades: [
      {
        tradeNo: 25,
        symbol: 'USDJPY',
        side: 'BUY',
        volume: t25.volume,
        digits: 3,
        entryPrice: t25.entryPrice,
        sl: t25.sl,
        netProfit: t25.netProfit,
        balanceAfter: t25.balanceAfter,
        rMultiple: t25.rMultiple
      },
      {
        tradeNo: 30,
        symbol: 'USDJPY',
        side: 'BUY',
        volume: t30.volume,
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
      },
      {
        tradeNo: 32,
        symbol: 'USDJPY',
        side: 'BUY',
        volume: t32.volume,
        digits: 3,
        entryPrice: t32.entryPrice,
        sl: t32.sl,
        netProfit: t32.netProfit,
        balanceAfter: t32.balanceAfter,
        rMultiple: t32.rMultiple
      }
    ]
  },
  seriesMeta: {
    tradeNumbers: [32],
    ledgerPath: path.join(ROOT, 'data', 'ledger-100.json'),
    progressLabel: '032/100'
  },
  zones: [
    {
      id: 'zone-1-hook',
      layout: 'cold-open',
      kicker: 'TẬP 08 · TÂM LÝ GIAO DỊCH · VỐN $1,000',
      heading: 'THUA 6 LỆNH LIÊN TIẾP · CÓ DÁM VÀO LỆNH THỨ 7?',
      accent: 'red',
      image: '@assets/illustrations/trading/wick-sweep-lens.png',
      coldOpen: {
        badge: 'TÂM LÝ TRADING · KỶ LUẬT VỐN $1,000',
        headline: 'THUA 6 LỆNH LIÊN TIẾP · CÓ DÁM VÀO LỆNH THỨ 7?',
        question: 'Sau cú cắt lỗ nặng -$55.07, điều gì khiến 95% trader tự tay phá hủy tài khoản?',
        flashTradeNo: 32,
        darkMode: true
      },
      midnight: {
        kicker: 'TẬP 08 · TÂM LÝ GIAO DỊCH · VỐN $1,000',
        headlineParts: ['Thua 6 lệnh liên tiếp, ', 'có dám vào lệnh thứ 7?'],
        hook: {
          bgImage: 'images/thumb-hero-bg.png',
          newsAccent: 'gold',
          streakItems: [
            { no: '#014', sym: 'JPY', pnl: '-$5.28' },
            { no: '#018', sym: 'JPY', pnl: '-$0.97' },
            { no: '#025', sym: 'JPY', pnl: '-$7.94' },
            { no: '#030', sym: 'JPY', pnl: '-$2.53' },
            { no: '#032', sym: 'JPY', pnl: '???' }
          ]
        },
        story: {
          beats: [
            {
              atSec: 0,
              line1: 'Thua 6 lệnh liên tiếp,',
              line2: 'có dám vào lệnh thứ 7?',
              accent: 'red',
              mood: 'red'
            }
          ],
          heroTag: 'TÂM LÝ GIAO DỊCH · SAU LỆNH VÀNG -$55.07',
          heroTitle: '6 lệnh đỏ USDJPY liền!',
          heroSub: 'Né lệnh vì sợ hãi hay tăng lot gỡ gạc?',
          heroSubTone: 'gold',
          hpLabel: 'TÀI KHOẢN MT5',
          hpValue: '$884 → ???',
          hpPct: 88.4
        }
      },
      narration: [
        'Vừa dính cú cắt lỗ nặng 55$ ở tập trước, sáng hôm sau tín hiệu mới lại rơi đúng cặp USDJPY mà mình vừa thua sáu lệnh liên tiếp.',
        'Ở khoảnh khắc áp lực nhất đó, điều gì khiến 95% trader tự tay phá hủy tài khoản?'
      ],
      callout: {
        text: 'Áp lực tâm lý kép: vừa mất -$55.07 Vàng lại gặp đúng cặp USDJPY đang thua 6 lệnh liền.',
        kind: 'note',
        accent: 'red'
      }
    },
    {
      id: 'zone-2-psychology',
      layout: 'timeline-steps',
      kicker: 'TÂM LÝ GIAO DỊCH · 2 BẪY CHẾT NGƯỜI',
      heading: 'SỢ HÃI NÉ LỆNH · TĂNG LOT GỠ GẠC',
      accent: 'amber',
      image: '@assets/illustrations/trading/wick-sweep-lens.png',
      midnight: {
        kicker: 'TÂM LÝ GIAO DỊCH · 2 BẪY CHẾT NGƯỜI',
        headlineParts: ['Sau lệnh thua lớn, ', 'hai cái bẫy luôn chờ sẵn'],
        story: {
          beats: [
            {
              atSec: 0,
              line1: 'Sau lệnh cắt lỗ nặng,',
              line2: 'hai cái bẫy luôn chờ sẵn',
              subLine: 'Cảm xúc đẩy trader phản xạ sai ở đúng thời điểm nhạy cảm nhất.',
              accent: 'gold',
              mood: 'gold'
            },
            {
              atSec: 5.16,
              line1: 'Bẫy 1: Sợ hãi né lệnh',
              line2: 'bỏ lỡ đúng nhịp đảo chiều',
              accent: 'red',
              mood: 'red'
            },
            {
              atSec: 12.56,
              line1: 'Bẫy 2: Tăng lot gỡ gạc',
              line2: 'sai thêm một lệnh là vỡ trận',
              accent: 'red',
              mood: 'red'
            },
            {
              atSec: 21.67,
              line1: 'Lối thoát duy nhất:',
              line2: 'giữ nguyên khối lượng nhỏ',
              accent: 'green',
              mood: 'green'
            }
          ],
          conceptCards: [
            {
              num: '01',
              tone: 'red',
              title: 'Bẫy 1: Sợ hãi bỏ lệnh',
              sub: 'Né cặp vừa thua 6 lệnh → mất nhịp đảo chiều',
              badge: 'NÉ LỆNH',
              atSec: 5.16
            },
            {
              num: '02',
              tone: 'red',
              title: 'Bẫy 2: Tăng lot gỡ gạc',
              sub: 'Gấp 3 đến 5 lần lot → lao dốc khi sai tiếp',
              badge: 'GỠ GẠC',
              atSec: 12.56
            },
            {
              num: '03',
              tone: 'green',
              title: 'Kỷ luật: Giữ chuẩn 0,03 lot',
              sub: 'Tách cảm xúc lệnh cũ → rủi ro dưới 1% vốn',
              badge: 'KỶ LUẬT',
              atSec: 21.67
            }
          ],
          ruleBar: '1 LỆNH ĐƠN LẺ = NGẪU NHIÊN  ·  100 LỆNH = KỶ LUẬT',
          ruleAtSec: 24.10
        }
      },
      narration: [
        'Sau một lệnh cắt lỗ nặng, bộ não thường đẩy trader rơi thẳng vào hai cái bẫy tâm lý quen thuộc.',
        'Thứ nhất là sợ hãi né lệnh: thấy một cặp tiền vừa thua sáu lệnh liên tiếp nên vội bỏ qua, rồi vô tình đánh mất đúng lệnh thắng giúp đảo chiều chuỗi thua.',
        'Thứ hai nguy hiểm hơn, là tâm lý gỡ gạc: muốn tăng gấp ba, gấp năm khối lượng để ăn lại ngay 55$ vừa mất, nhưng chỉ cần sai thêm một nhịp là tài khoản lao dốc không phanh.',
        'Cách duy nhất để đi hết hành trình 100 lệnh là tách cảm xúc khỏi lệnh trước, và giữ nguyên khối lượng nhỏ theo đúng kế hoạch.'
      ],
      callout: {
        text: 'Tách cảm xúc khỏi lệnh thua cũ và giữ nguyên khối lượng nhỏ theo kế hoạch.',
        kind: 'note',
        accent: 'amber'
      }
    },
    {
      id: 'zone-3-trade-032-jpy',
      layout: 'chart-focus',
      kicker: 'LỆNH #032 · USDJPY BUY H1',
      heading: 'GIỮ KỶ LUẬT 0,03 LOT · PHÁ CHUỖI 6 LỆNH ĐỎ (+8,87$)',
      accent: 'green',
      image: 'images/trade-wave-032.png',
      tradeData: t32,
      midnight: {
        kicker: 'LỆNH #032 · USDJPY BUY H1',
        headlineParts: ['Giữ kỷ luật 0,03 lot ', 'phá chuỗi đỏ +8,87$'],
        story: {
          chartFromSec: 0.25,
          hitLocalSec: 24.44,
          hpStartSec: 22.20,
          hpLiveLabel: 'VỐN MT5 HỒI PHỤC',
          hpHitLabel: 'PHÁ CHUỖI ĐỎ USDJPY',
          beats: [
            {
              atSec: 0,
              line1: 'Lệnh #32 mua USDJPY',
              line2: 'giữ chuẩn 0,03 lot (< 1% vốn)',
              subLine: 'Không sợ hãi né lệnh, cũng không tăng khối lượng để gỡ gạc.',
              accent: 'gold',
              mood: 'gold',
              stageTag: '#32 · USDJPY H1',
              stageTagTone: 'gold',
              focusFrom: 0,
              showHpBar: false
            },
            {
              atSec: 9.29,
              line1: 'Tiếng thứ 6 rũ ngược -20 pip',
              line2: 'thử thách tâm lý cắt tay!',
              accent: 'red',
              mood: 'red',
              stageTag: '#32 · RŨ TÂM LÝ',
              stageTagTone: 'red',
              focusFrom: 5,
              showHpBar: false
            },
            {
              atSec: 16.17,
              line1: 'Bật +55 pip rồi xả nửa lãi',
              line2: 'kiên định không chốt non',
              accent: 'gold',
              mood: 'gold',
              stageTag: '#32 · GIỮ KỶ LUẬT',
              stageTagTone: 'gold',
              focusFrom: 6,
              showHpBar: false
            },
            {
              atSec: 24.40,
              line1: 'Chốt lời +8,87$ (+1,13R)',
              line2: 'cắt đứt chuỗi 6 lệnh đỏ!',
              accent: 'green',
              mood: 'green',
              stageTag: '#32 · +1.13R',
              stageTagTone: 'green',
              focusFrom: 10,
              showHpBar: true
            }
          ],
          lines: [
            { price: t32.sl, tone: 'red', dashed: true, leftLabel: 'SL 160.738', atSec: 0.2, dimAfterSec: 24.44 },
            { price: t32.entryPrice, tone: 'gold', dashed: true, leftLabel: 'BUY 161.160', atSec: 0.2, dimAfterSec: 24.44 },
            { price: t32.exitPrice, tone: 'green', dashed: true, leftLabel: 'EXIT 161.638', atSec: 24.20 }
          ],
          pills: [
            {
              idx: 5,
              anchor: 'low',
              text: 'Rũ ngược -20 pip!',
              dy: -160,
              align: 'right',
              bg: '#F44E6B',
              fg: '#F5F7FA',
              w: 274,
              atSec: 11.80,
              hideAfterSec: 16.15
            },
            {
              idx: 8,
              anchor: 'low',
              text: 'Xả lại nửa phần lãi',
              dy: 84,
              align: 'left',
              bg: '#E5C16B',
              fg: '#07090D',
              w: 294,
              atSec: 18.15,
              hideAfterSec: 24.35
            },
            {
              idx: 12,
              anchor: 'high',
              text: 'phá chuỗi đỏ · +8,87$',
              dy: -68,
              align: 'left',
              bg: '#2DD4A0',
              fg: '#07090D',
              w: 326,
              atSec: 24.44
            }
          ]
        }
      },
      narration: [
        'Và đó chính là cách mình bước vào lệnh #32, vị thế mua USDJPY quanh vùng 161,16 với khối lượng chuẩn 0,03 lot, rủi ro chưa tới 1% vốn.',
        'Thị trường thử thách ngay từ tiếng thứ sáu, khi giá bất ngờ rũ ngược hơn 20 pip, rất dễ khiến ai yếu tâm lý bấm cắt lỗ bằng tay.',
        'Đến khi giá bật mạnh hơn 50 pip rồi xả ngược mất nửa phần lãi, mình vẫn ngồi yên giữ đúng nguyên tắc không chốt non.',
        'Kết quả sau gần mười hai tiếng, vị thế này *chốt lời* gọn 8,87$, đạt dương 1,13R và chính thức cắt đứt chuỗi sáu lệnh thua liên tiếp trên USDJPY!'
      ],
      badge: { text: '+$8.87 (+1.13R)', color: 'green', style: 'circle' },
      callout: { text: 'Giữ kỷ luật 0.03 lot qua 2 nhịp rung lắc H1, chốt +$8.87 (+1.13R).', kind: 'note', accent: 'green' },
      sfx: { kind: 'tp-kaching', matchPhrase: 'chốt lời', gain: 0.6 }
    },
    {
      id: 'zone-last-equity',
      layout: 'equity-scoreboard',
      kicker: 'TỔNG KẾT TẬP 08 · MỐC 032 / 100 LỆNH MT5',
      heading: 'VỐN HỒI $893.32 · TỶ LỆ THẮNG VƯỢT 40,6%',
      accent: 'green',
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
        kicker: 'TỔNG KẾT TẬP 08 · MỐC 032 / 100 LỆNH MT5',
        headlineParts: ['Khép lại Tập 8 ', 'vượt lại mốc 40,6%!'],
        episodeNet: 8.87,
        story: {
          endPillTone: 'green',
          endPillText: 'Bật lên $893,32',
          phase2AtSec: 17.30,
          focusBAtSec: 24.55,
          ctaAtSec: 27.15,
          optionA: 'Giữ khối lượng nhỏ vào đúng kế hoạch',
          optionB: 'Bỏ qua lệnh đó chờ nguôi cảm xúc',
          ctaBar: 'Theo dõi kênh  ·  Copy Trade XM ở phần mô tả',
          beats: [
            {
              atSec: 0,
              line1: 'Tập 8 (+8,87$ · +1,13R)',
              line2: 'tỷ lệ thắng vượt 40,6%!',
              accent: 'green',
              mood: 'green'
            },
            {
              atSec: 9.05,
              line1: 'Cảm xúc không được phép',
              line2: 'điều khiển khối lượng lệnh',
              accent: 'gold',
              mood: 'gold'
            },
            {
              atSec: 17.30,
              line1: 'Vừa thua nặng gặp cặp đỏ',
              line2: 'bạn chọn A hay B?',
              subLine: 'Sau cú cắt lỗ -55$ và 6 lệnh thua liền trên cùng một cặp tiền.',
              accent: 'gold',
              mood: 'gold'
            }
          ]
        }
      },
      narration: [
        'Khép lại tập 8 ở mốc 32 trên 100 lệnh, tài khoản hồi lên 893,32$ và tỷ lệ thắng chính thức vượt lại mốc 40,6%.',
        'Số tiền 8,87$ không lớn bằng cú cắt lỗ 55$ trước đó, nhưng nó chứng minh một điều quan trọng hơn nhiều: mình không để cảm xúc điều khiển khối lượng lệnh.',
        'Nếu vừa cắt lỗ nặng mà tín hiệu kế tiếp lại rơi đúng cặp tiền bạn đã thua sáu lệnh liên tiếp, bạn chọn A: giữ khối lượng nhỏ vào đúng kế hoạch, hay B: bỏ qua lệnh đó chờ nguôi cảm xúc?',
        'Bình luận A hoặc B bên dưới, theo dõi mình trên kênh và qua Copy Trade XM ở phần mô tả nhé!'
      ],
      badge: { text: 'SỐ DƯ $893.32', color: 'green', style: 'underline' },
      notes: ['Tập 8 +$8.87 (+1.13R) · Winrate 40.6%'],
      cta: {
        title: 'Theo dõi hành trình tới lệnh #100',
        subtext: 'Minh bạch 100% lệnh thật MT5',
        buttonText: 'Theo dõi kênh',
        accent: 'green'
      }
    }
  ]
};

const outPath = path.join(ROOT, 'projects', SLUG, 'episode.json');
fs.writeFileSync(outPath, JSON.stringify(episode, null, 2) + '\n', 'utf8');
console.log('WROTE:', outPath, 'publishTitleLen:', episode.publishTitle.length, 'seriesLen:', eqSeries.length);
