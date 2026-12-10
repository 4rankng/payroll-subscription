package billing

import (
	"fmt"
	"strings"
)

// bulkTransferEmailSubject is the chuyển lô email subject line.
func bulkTransferEmailSubject(req BulkTransferRequest) string {
	return fmt.Sprintf("File chuyển lô thanh toán lương – %s đến %s",
		req.FromDate.Format("02/01/2006"), req.ToDate.Format("02/01/2006"))
}

// renderBulkTransferEmailBody is the chuyển lô email body: a branded summary
// card (period, beneficiary count, total) mirroring the house email style of
// the password-reset template. Every beneficiary row lives only in the
// attached workbook; employees excluded for incomplete bank details are NOT
// listed in the email.
func renderBulkTransferEmailBody(data *BulkTransferData, req BulkTransferRequest) string {
	window := req.FromDate.Format("02/01/2006") + " – " + req.ToDate.Format("02/01/2006")
	// A window split over the per-file cap attaches several part-files; one
	// clause names the split so the payer imports the parts in order.
	intro := "TingTing Soft gửi đính kèm file Excel chuyển lô thanh toán lương kỳ <strong>" + window + "</strong> để Quý Công ty nhập vào ứng dụng MBank thực hiện chuyển khoản lương cho người lao động."
	if len(data.Files) > 1 {
		intro += fmt.Sprintf(" Do tổng số tiền vượt quá hạn mức của một file chuyển khoản, kỳ này được chia thành <strong>%d file</strong> (đánh số thứ tự); Quý Công ty vui lòng nhập lần lượt vào ứng dụng MBank.", len(data.Files))
	}

	var b strings.Builder
	b.WriteString(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Chuyển lô thanh toán lương</title>
</head>
<body style="margin:0;padding:0;background:#f5f7fb;color:#172033;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f7fb;margin:0;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="width:100%;max-width:520px;border-collapse:separate;border-spacing:0;">
        <tr>
          <td style="padding:0 0 14px;">
            <img src="https://pay.tingtingsoft.vn/email-banner.jpg?v=20261128" alt="TingTing Soft" width="520" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:16px;">
          </td>
        </tr>
        <tr>
          <td style="background:#ffffff;border:1px solid #e6eaf2;border-radius:16px;padding:30px 32px;box-shadow:0 10px 30px rgba(15,23,42,0.06);">
            <p style="margin:0 0 8px;color:#64748b;font-size:13px;line-height:20px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;">Chuyển lô thanh toán lương</p>
            <h1 style="margin:0;color:#111827;font-size:22px;line-height:30px;font-weight:700;">File chuyển lô MBank</h1>
            <p style="margin:16px 0 0;color:#334155;font-size:15px;line-height:24px;">Kính gửi Quý Công ty,</p>
            <p style="margin:8px 0 0;color:#334155;font-size:15px;line-height:24px;">` + intro + `</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border:1px solid #e6eaf2;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;">
              <tr>
                <td style="padding:12px 16px;color:#64748b;font-size:13px;line-height:20px;width:45%;">Kỳ thanh toán</td>
                <td style="padding:12px 16px;color:#111827;font-size:14px;line-height:20px;font-weight:600;">` + window + `</td>
              </tr>
              <tr>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#64748b;font-size:13px;line-height:20px;">Số người thụ hưởng</td>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#111827;font-size:14px;line-height:20px;font-weight:600;">` + fmt.Sprintf("%d", data.Beneficiaries) + `</td>
              </tr>
              <tr>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#64748b;font-size:13px;line-height:20px;">Tổng tiền</td>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#0a7d3c;font-size:16px;line-height:22px;font-weight:700;">` + formatVnd(data.TotalVnd) + ` VND</td>
              </tr>
            </table>`)
	b.WriteString(`
            <p style="margin:16px 0 0;color:#64748b;font-size:13px;line-height:21px;">Chi tiết danh sách người thụ hưởng nằm trong file đính kèm (eMB_BulkPayment). Vui lòng kiểm tra kỹ thông tin trước khi thực hiện chuyển khoản.</p>
            <p style="margin:20px 0 0;color:#334155;font-size:15px;line-height:24px;">Trân trọng,<br><strong>TING TING SOFT</strong></p>
          </td>
        </tr>
        <tr><td style="padding:16px 8px 0;text-align:center;color:#94a3b8;font-size:12px;line-height:18px;">Email tự động từ TingTing — vui lòng không trả lời.</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`)
	return b.String()
}

// renderBulkTransferEmailText is the plain-text alternative of the same
// summary for clients that strip HTML.
func renderBulkTransferEmailText(data *BulkTransferData, req BulkTransferRequest) string {
	window := req.FromDate.Format("02/01/2006") + " – " + req.ToDate.Format("02/01/2006")
	intro := "TingTing Soft gửi đính kèm file Excel chuyển lô thanh toán lương kỳ " + window + " để Quý Công ty nhập vào ứng dụng MBank thực hiện chuyển khoản lương cho người lao động."
	if len(data.Files) > 1 {
		intro += fmt.Sprintf(" Do tổng số tiền vượt quá hạn mức của một file chuyển khoản, kỳ này được chia thành %d file (đánh số thứ tự); Quý Công ty vui lòng nhập lần lượt vào ứng dụng MBank.", len(data.Files))
	}
	lines := []string{
		"Kính gửi Quý Công ty,",
		"",
		intro,
		"",
		"Kỳ thanh toán: " + window,
		"Số người thụ hưởng: " + fmt.Sprintf("%d", data.Beneficiaries),
		"Tổng tiền: " + formatVnd(data.TotalVnd) + " VND",
		"",
		"Chi tiết danh sách người thụ hưởng nằm trong file đính kèm (eMB_BulkPayment).",
		"Vui lòng kiểm tra kỹ thông tin trước khi thực hiện chuyển khoản.",
		"",
		"Trân trọng,",
		"TING TING SOFT",
		"",
		"— Email tự động từ TingTing",
	}
	return strings.Join(lines, "\n")
}

// formatVnd groups digits with dots, the Vietnamese money convention:
// 12345678 -> "12.345.678".
func formatVnd(v int64) string {
	digits := fmt.Sprintf("%d", v)
	if len(digits) <= 3 {
		return digits
	}
	var b strings.Builder
	head := len(digits) % 3
	if head > 0 {
		b.WriteString(digits[:head])
	}
	for i := head; i < len(digits); i += 3 {
		if b.Len() > 0 {
			b.WriteByte('.')
		}
		b.WriteString(digits[i : i+3])
	}
	return b.String()
}
