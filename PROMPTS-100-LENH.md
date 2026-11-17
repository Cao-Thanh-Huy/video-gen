# Sổ Tay Vận Hành "Hành Trình 100 Lệnh Đầu Tiên" (Windows Laptop Server + Antigravity)

## 1. Cài Đặt 1 Lần Trên Máy Windows Server Đã Có MT5

1. Mở PowerShell tại thư mục dự án `stickman-custom` và cài thêm thư viện Python đọc MT5 chính chủ:
   ```powershell
   pip install MetaTrader5
   npm run doctor
   ```
2. Mở phần mềm **MT5** trên Windows Server, đăng nhập sẵn tài khoản Live/Demo đang chạy Bot (không cần sửa code EA).
3. Kiểm tra cấu hình mát máy đã khóa trong `config/resources.json`:
   ```powershell
   npm run resources
   ```
   *(Mặc định đã khóa `eco`, tối đa `25% CPU`, `1 worker`, `priority: idle` để laptop cũ không nóng và MT5 luôn được ưu tiên tuyệt đối).*

---

## 2. Bộ 5 Câu Lệnh Chuẩn Mở Antigravity Dùng Hằng Ngày

### Prompt 1 — Khởi Tạo Mốc Lệnh `#001` (Chỉ chạy 1 lần đầu tiên)
> Dùng skill `stickman-studio`, chạy `npm run mt5:sync -- --since 2026-11-13` để thiết lập mốc bắt đầu Hành Trình 100 Lệnh từ tài khoản MT5 đang mở (chỉ lấy lệnh đã đóng). Báo cáo lại số dư, số lệnh đã nhập và gợi ý tập tiếp theo.
*(Lưu ý: Nếu muốn lọc riêng 1 Bot theo Magic Number hoặc 1 mã, thêm `--magic <số>` hoặc `--symbol <mã>`).*

### Prompt 2 — Hỏi Lịch Hôm Nay (Mở đầu mỗi ngày)
> Dùng skill `stickman-studio`, chạy `npm run mt5:sync` để kiểm tra có lệnh MT5 mới nào vừa đóng không, thống kê tiến độ X/100 lệnh hiện tại và gợi ý hôm nay nên làm `trade-batch`, `hot-news`, `topic` hay `weekly-100`.

### Prompt 3 — Dựng Video Phân Tích 1–3 Lệnh Mới Đóng (`trade-batch` · `16:9`)
> Dùng skill `stickman-studio`, lấy các lệnh mới đóng chưa lên sóng trong `data/ledger-100.json`, chạy `npm run mt5:prepare` tạo biểu đồ nến Nhật OHLC (`Entry -> Exit`, `MAE/MFE`), biên tập kịch bản lời thoại súc tích có phân tích sâu và ngắt nhịp tự nhiên (`[ngắt Xs]`) theo phong cách Stoic cho giọng Hải Đăng (45–60 giây, khung ngang `16:9`, kết thúc bằng Follow CTA), rồi chạy `npm run build` xuất video hoàn chỉnh và kiểm tra `film-contact-sheet.jpg`.

### Prompt 4 — Săn Tin Nóng Trading 24h Qua Từ Internet (`hot-news` · `16:9`)
> Dùng skill `stickman-studio`, hãy tìm 1 sự kiện/tin nóng thị trường tài chính đáng chú ý trong 24 giờ qua (Vàng, BTC, USD, tin vĩ mô hoặc cú biến động mạnh) từ nguồn tin uy tín trên Internet. Khởi tạo tập `hot-news` (`16:9`, 45–55 giây), viết kịch bản theo góc nhìn "Đám đông cảm tính vs. Hệ thống quản trị vốn Bot MT5" liên hệ về hành trình 100 lệnh, sau đó `npm run build` và kiểm tra `film-contact-sheet.jpg`.

### Prompt 5 — Dựng Video Chủ Đề Kiến Thức (`topic`) Hoặc Tổng Kết Cuối Tuần (`weekly-100`)
* **Ngày xen kẽ cần làm kiến thức (`topic`):**
  > Dùng skill `stickman-studio`, khởi tạo 1 tập `topic` (`16:9`, 45–55 giây) giải thích về **[chọn 1 chủ đề: vì sao Winrate 49% vẫn có lãi / cách vượt qua chuỗi thua 5 lệnh / tại sao Live bị trượt giá 0.5 pip / cơ chế phanh MaxDD]**, móc nối với tiến độ hiện tại trong `data/ledger-100.json`, rồi `npm run build` và kiểm tra Contact Sheet.
* **Cuối tuần tổng hợp (`weekly-100`):**
  > Dùng skill `stickman-studio`, đồng bộ hết lệnh trong tuần từ MT5, chạy `npm run mt5:prepare` với `--template weekly-100` để vẽ đường cong vốn `equity-100.png` và các lệnh tiêu biểu tuần qua, viết lời thoại tổng kết trung thực độ ổn định của hệ thống tại mốc X/100 lệnh, chạy `npm run build` và kiểm tra `film-contact-sheet.jpg`.
