# Kiểm tra phần đọc nội dung

Bộ kiểm thử dùng Chrome/Chromium thật để kiểm tra tọa độ chữ, cấu trúc HTML
lồng nhau, DOM thay mới, Shadow DOM mở và luồng khoanh vùng. Mọi thông điệp
được giữ trong trang thử; không gọi API AI và không truy cập website thi.

Cần Node.js và Playwright. Chạy từ thư mục extension:

```powershell
node --test tests/extraction.test.cjs
```

Nếu Playwright hoặc trình duyệt nằm ở vị trí riêng, đặt `QUIZPEEK_PLAYWRIGHT`
thành đường dẫn gói Playwright và `QUIZPEEK_BROWSER` thành đường dẫn Chrome.

## Phạm vi của thay đổi

- Đọc lại nội dung đang hiển thị trong vùng khoanh ở mỗi lần kích hoạt; không
  phụ thuộc class hoặc bộ chọn riêng của nền tảng.
- Giữ các đoạn văn bản lồng nhau, nút/lựa chọn và các lựa chọn trùng nội dung.
- Loại chữ ẩn, ngoài vùng chọn, ngoài màn hình và giao diện của extension.
- Đi theo Shadow DOM mở và slot; iframe và đồ họa chuyển sang nhánh ảnh hiện có.
- Chuyển sang ảnh khi gặp CSS tạo nội dung, một số dạng đảo thứ tự hiển thị,
  chữ bị cắt hoặc giới hạn 15.000 node / 60.000 ký tự / độ sâu 128.

Đây là kiểm thử trang mẫu, chưa chứng minh khả năng tương thích trên Wayground
thực tế hoặc độ chính xác của AI. Không tự mở rộng vùng khoanh: cần chọn đủ câu
hỏi và mọi lựa chọn. Không đọc xuyên Shadow DOM đóng, nội dung chưa hiển thị,
nội dung trong iframe hay ngoài vùng chọn. Nhánh ảnh có thể hỗ trợ phần đang
nhìn thấy nhưng không bảo đảm đọc đúng. Thay đổi không thêm chế độ tự động theo
dõi câu hỏi, tự chọn hay tự nộp đáp án.

Sau khi sửa mã, tải lại extension trong trang quản lý tiện ích và tải lại tab
cần sử dụng để thay thế bản content script đã được nạp trước đó.

## Kiểm tra trực tiếp Wayground ngày 05/11/2026

Đã mở bài công khai “Vòng quanh thế giới” (8 câu), bắt đầu chế độ solo và chạy
đúng hàm `extractContentFromRect` trên DOM thật của câu 1. Ở viewport 1440 × 1000,
kết quả chứa toàn bộ văn bản câu hỏi và cả 5 lựa chọn theo thứ tự hiển thị.
`hasVisual` là `true`, nên luồng khoanh vùng thực tế sẽ dùng nhánh ảnh.

Ở cửa sổ hẹp 566 × 615, nội dung nằm trong vùng cuộn: chỉ có phần câu hỏi và
3 lựa chọn giao với vùng nhìn thấy; 2 lựa chọn còn lại bị loại. Nhánh ảnh cũng
không thể lấy phần nằm ngoài màn hình. Đây là giới hạn thực tế, chưa được sửa.

Không chọn hoặc nộp đáp án. Chưa kiểm tra câu 2–8, toàn bộ extension được cài
trong trình duyệt, API AI hoặc thay đổi DOM giữa các câu trên Wayground thật.
Bằng chứng: `evidence/wayground-desktop.png` và
`evidence/wayground-first-question.json`. Không lưu URL phiên chơi.

## Kiểm thử Wayground DOM & Click trực tiếp

Ngoài bộ kiểm thử khoanh vùng trên, dự án có thêm kiểm thử cho chế độ đọc & click DOM trực tiếp trên Wayground (`wayground.com` / `quizizz.com`):

```powershell
node --test tests/wayground-solver.test.mjs
node --test tests/wayground-dom.test.cjs
```

- `tests/wayground-solver.test.mjs`: Kiểm thử unit cho [core/solver.js](../core/solver.js) (JSON có cấu trúc, single/multi-select/open-ended, `abstain`, `thinkingConfig` fallback, kiểm tra URL & giới hạn tải ảnh).
- `tests/wayground-dom.test.cjs`: Kiểm thử [wayground-adapter.js](../wayground-adapter.js) trên cấu trúc DOM Wayground (`is-mcq`, `is-msq` + Submit, câu hỏi chỉ có ảnh, KaTeX, `fib-text-input`, màn meme/`?page=nps`), và chạy tích hợp MV3 extension thật trong Playwright Chromium (hủy request trễ/chờ click, `Alt+K`, `popup.html`). Đặt `QUIZPEEK_EXT_BROWSER` nếu cần chỉ định binary Chromium hỗ trợ `--load-extension`.
