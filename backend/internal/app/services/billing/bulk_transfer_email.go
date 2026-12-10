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
// attached workbook; employees excluded for incomplete bank details are
// listed in the body because the payer must chase them before paying.
func renderBulkTransferEmailBody(data *BulkTransferData, req BulkTransferRequest) string {
	window := req.FromDate.Format("02/01/2006") + " – " + req.ToDate.Format("02/01/2006")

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
            <p style="margin:16px 0 0;color:#334155;font-size:15px;line-height:24px;">Xin chào,</p>
            <p style="margin:8px 0 0;color:#334155;font-size:15px;line-height:24px;">File Excel chuyển lô cho kỳ thanh toán <strong>` + window + `</strong> được đính kèm theo email này. Vui lòng nhập file vào ứng dụng MBank để thực hiện chuyển khoản hàng loạt.</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border:1px solid #e6eaf2;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;">
              <tr>
                <td style="padding:12px 16px;color:#64748b;font-size:13px;line-height:20px;width:45%;">Kỳ thanh toán</td>
                <td style="padding:12px 16px;color:#111827;font-size:14px;line-height:20px;font-weight:600;">` + window + `</td>
              </tr>
              <tr>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#64748b;font-size:13px;line-height:20px;">Số người thụ hưởng</td>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#111827;font-size:14px;line-height:20px;font-weight:600;">` + fmt.Sprintf("%d", data.RowCount) + `</td>
              </tr>
              <tr>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#64748b;font-size:13px;line-height:20px;">Tổng tiền</td>
                <td style="padding:12px 16px;border-top:1px solid #e6eaf2;color:#0a7d3c;font-size:16px;line-height:22px;font-weight:700;">` + formatVnd(data.TotalVnd) + ` VND</td>
              </tr>
            </table>`)
	if len(data.Skipped) > 0 {
		b.WriteString(`
            <p style="margin:0 0 6px;color:#b45309;font-size:13px;line-height:20px;font-weight:600;">Chưa đưa vào file — thiếu thông tin ngân hàng:</p>
            <ul style="margin:0 0 4px;padding:0 0 0 18px;color:#64748b;font-size:13px;line-height:21px;">`)
		shown := data.Skipped
		if len(shown) > 10 {
			shown = shown[:10]
		}
		for _, s := range shown {
			fmt.Fprintf(&b, "<li>%s — %s</li>", escapeHTMLText(s.Name), escapeHTMLText(s.Reason))
		}
		b.WriteString(`</ul>`)
		if extra := len(data.Skipped) - len(shown); extra > 0 {
			fmt.Fprintf(&b, `<p style="margin:0;color:#64748b;font-size:13px;line-height:21px;">… và %d nhân viên khác.</p>`, extra)
		}
	}
	b.WriteString(`
            <p style="margin:16px 0 0;color:#64748b;font-size:13px;line-height:21px;">Chi tiết từng người thụ hưởng nằm trong file đính kèm (eMB_BulkPayment). Vui lòng kiểm tra lại trước khi chuyển khoản.</p>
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
	lines := []string{
		"Xin chào,",
		"",
		"File Excel chuyển lô MBank cho kỳ thanh toán " + window + " được đính kèm theo email này.",
		"Vui lòng nhập file vào ứng dụng MBank để thực hiện chuyển khoản hàng loạt.",
		"",
		"Kỳ thanh toán: " + window,
		"Số người thụ hưởng: " + fmt.Sprintf("%d", data.RowCount),
		"Tổng tiền: " + formatVnd(data.TotalVnd) + " VND",
	}
	if len(data.Skipped) > 0 {
		lines = append(lines, "", "Chưa đưa vào file (thiếu thông tin ngân hàng):")
		for _, s := range data.Skipped {
			lines = append(lines, "- "+s.Name+" — "+s.Reason)
		}
	}
	lines = append(lines,
		"",
		"Chi tiết từng người thụ hưởng nằm trong file đính kèm (eMB_BulkPayment).",
		"",
		"— Email tự động từ TingTing",
	)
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
